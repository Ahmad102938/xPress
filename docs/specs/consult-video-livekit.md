# Online consultations over video (LiveKit): VID1

Status: owner approved the plan on 2027-01-01; goldfish review recorded in §16. Local build only: no remote push, no commit.

## 1. Goal and limits

A patient with a **confirmed online booking** and their doctor can hold a video call. The server decides who may join and when; we keep an evidence timeline and work out one result per consultation.

Not in this task: creating online bookings in the apps, payment, refunds, recording, chat, screen sharing, prescriptions, telemedicine consent and identity checks, reminders, `apps/mobile`. **Real patients must not use this until** payment, consent and the identity check of `docs/specs/online-consultation.md` are built; the flag stays off in production.

Words: *booking* = a `public.appointments` row with `mode = 'online'`; *consultation* = its one `public.consultations` row; *party* = the booking account (`booked_by`; a guardian for a minor) or the doctor; *connection* = one LiveKit participant session (SID); *check-in* = a browser's 30-second "still connected" call.

### 1.1 Where this differs from `online-consultation.md` (this document wins)

| Umbrella spec | Here | Why |
|---|---|---|
| Payment before video | Video first | Owner, 2027-01-01 |
| `consult_sessions` / `consult_events` | `consultations` / `consultation_events` | Owner's brief |
| Many money outcomes | Five results, no money effect | Owner: "Do not trigger refunds yet" |
| `consult_can_run` | `consultation_access` | Same rules; one predicate used by every call |
| btree_gist EXCLUDE | The existing trigger overlap rule, which already covers the doctor's whole day | No booking path is added here; OC1a may add it |
| `/appointments/<id>/join` | `/consultations/<id>` | Needs its own headers and a full page load (§8) |

## 2. Migrations (new files only)

| File | Content |
|---|---|
| `20270101100000_vid1a_online_appointments.sql` | §3 |
| `20270101110000_vid1b_consultations.sql` | §4 |
| `20270101120000_vid1c_consultation_functions.sql` | §5 |
| `20270101130000_vid1d_consultation_job.sql` | §6 |

All are additive for deployed apps: no online row exists until someone runs the sample script, and every current reader keeps returning clinic rows only.

## 3. Online rows in `appointments`

- `mode text not null default 'clinic' check (mode in ('clinic','online'))`.
- `clinic_id` and `link_id` lose NOT NULL. `appointments_mode_ck`: clinic rows have both and `payment_mode='pay_at_clinic'`; online rows have neither and `payment_mode='prepaid'`. `appointments_payment_mode_check` is recreated to allow `prepaid`.
- `appointments_guard` is replaced with `mode` added to the frozen columns. Its overlap rule is by doctor, so an online booking blocks clinic times and the reverse.
- Clients have no insert privilege and no function inserts online rows. Only the sample script (§12) does.

Functions replaced (same signature, body unchanged but for the stated line):

| Function | Change |
|---|---|
| `appointment_flag` | both selects gain `a.mode = 'clinic'` (a clinic-less row must not enter the clinic notice path) |
| `appointment_partner_rows`, `my_workspace_appointment_list` (both queries), `my_workspace_appointment` | `mode = 'clinic'`, else the clinic join returns null rows |
| `my_appointment_detail` | online row → `not_found` |
| `set_doctor_appointment_status`, `cancel_my_appointment`, `visit_move_internal` | online row → `wrong_mode`, before any change |
| `appointment_book_internal` (double-click lookup and same-day check), `visit_move_internal` (already-moved lookup) | `mode = 'clinic'`, so an online booking is never returned as a clinic booking; a real overlap is still `slot_taken` |

Checked and unchanged: inner-join on the clinic (`my_appointments`, `my_patient_notifications`, `admin_appointment_list`, `my_doctor_earnings`, `appointment_partner_row`), filter on the clinic or on `pay_at_clinic` (statements, settlements, offers admin), need `completed` (reviews; this task never changes `appointments.status`), or correct for both modes (`doctor_free_slots`, `hold_clinic_slot`, `offer_person_refusal`). Until the payment task, an online booking stays `confirmed` after its call; `consultations` holds the outcome.

## 4. Tables

### 4.1 `public.consultations`

| Column | Notes |
|---|---|
| `id uuid pk` | The only id in URLs |
| `appointment_id uuid not null unique → appointments on delete restrict` | One per booking |
| `room_name`, `doctor_identity`, `patient_identity text not null unique` | Random: `r_`/`d_`/`p_` + 32 hex characters from `gen_random_uuid()`. Never derived from our ids |
| `status text` | `scheduled → waiting → live → ended`; or `cancelled` |
| `patient_waiting_at`, `patient_seen_at`, `admitted_at`, `started_at`, `ended_at timestamptz` | waiting = first wait; seen = latest wait poll; started = first moment both were connected, written with the result |
| `room_closed_at timestamptz` | When a `room_finished` webhook (or the clean-up) confirmed the room of a closed consultation is gone; cleared if someone joins it again |
| `connected_seconds`, `video_seconds`, `audio_seconds integer` | null until the result; `video + audio = connected` (check) |
| `result text` | `completed`, `too_short`, `doctor_absent`, `patient_absent`, `technical_failure` |
| `needs_review boolean`, `review_reasons text[]` | §6.3 |
| `created_at`, `updated_at` | |

Checks: a result needs `status='ended'` and all three seconds; `ended_at` is set exactly when `status='ended'`. Trigger `consultations_guard`: identifiers never change; a result, once set, and its seconds never change. Deletes use `reject_mutation()`. An `after insert` trigger on `appointments` (online rows) creates the consultation, so "one per online booking" holds for every future booking path.

### 4.2 `public.consultation_events` (append-only)

`id bigint identity`, `consultation_id`, `provider_event_id text unique` (null for our own), `type text` (`room_started`, `room_finished`, `joined`, `left`, `aborted`, `waiting`, `token_issued`, `admitted`, `check_in`, `ended`), `actor_role` (`patient`, `doctor`, `system`), `occurred_at`, `received_at default clock_timestamp()`, `source` (`webhook`, `browser`, `server`), `connection_ref text`, `camera_on`, `mic_on boolean` (check-ins only). Checks: webhook rows have a provider id and others do not. Triggers reject UPDATE, DELETE and TRUNCATE for every role; all write privileges are revoked, including from `service_role`. Index `(consultation_id, occurred_at)`.

### 4.3 Access

RLS on both. `authenticated` gets column-level SELECT, without `room_name`, the identities, `provider_event_id`, `connection_ref` or review fields. Policies `consultations_select_party` (`id in …`) and `consultation_events_select_party` (`consultation_id in (select public.my_consultation_ids())`). That helper (executable by `authenticated`, as policies need) returns consultations whose booking the caller made and may still read (`booked_by = auth.uid()` and `actable_profile_ids('read')`), or whose doctor record the caller owns. `anon` and `service_role` get nothing. Staff have no table access and use `admin_consultation_list` (§5.4).

## 5. Functions

All `security definer`, `search_path=''`, revoked from `public, anon`, error keys as messages (`P0001`).

### 5.1 The one access rule

`consultation_access(p_id uuid, p_side text, p_lock boolean) → consultations` (internal). In order:

1. signed in, else `not_authenticated`;
2. `p_side='patient'`: as in §4.3; `'doctor'`: owns the doctor's `partners` row of type `independent_doctor`. Otherwise `not_found` (foreign and missing look the same);
3. booking `confirmed`, else `not_confirmed`; consultation not ended or cancelled, else `ended`;
4. doctor's `partner_applications.status='approved'`, else `doctor_unavailable` (suspension changes this status; pausing new bookings does not block a booked call);
5. `now() >= starts_at - online_join_before_minutes` else `too_early`; `now() < ends_at + online_after_minutes` else `too_late`.

`p_lock` takes the consultation row `for update`. Lock order is always the consultation only.

### 5.2 Called with the user's own session (granted to `authenticated`)

| Function | Does |
|---|---|
| `consultation_state(p_id, p_side)` | Party check only (steps 1-2). Times, `opens_at`, `closes_at`, `server_now`, status, result, `patient_waiting` (seen within 30 s), `admitted`, `blocked` (the §5.1 key or null), doctor name and speciality, and the patient's name. No room or identity |
| `consultation_join(p_id, p_side)` | §5.1 with lock. Patient not admitted: sets waiting/seen, `status='waiting'`, a `waiting` event at most every 20 s, returns `{state:'waiting'}`. Otherwise a `token_issued` event (at most one per side every 20 s), returns `{state:'ready', room, identity}` |
| `consultation_admit(p_id)` | Doctor only. Patient seen within 60 s, else `patient_not_waiting`. Sets `admitted_at`, `status='live'`, `admitted` event. Repeating it changes nothing |
| `consultation_check_in(p_id, p_side, p_connection, p_camera, p_mic)` | Takes the row lock. If the call is over, the window has passed, the booking is no longer confirmed, the doctor is no longer approved or the booker lost access to the profile: `{ended:true, room}`, so the server ends the room. A patient who was not admitted: `not_admitted`. Stores one row with the **server's** time; another from the same side within 20 s is accepted but not stored. `p_connection` is at most 64 letters, digits, `_`, `-` |
| `consultation_end(p_id)` | Doctor only. Party check; allowed once the patient was admitted, or from `starts_at + online_doctor_grace_minutes` (earlier: `too_early`, the doctor just leaves). Sets `ended`, `ended_at`, `ended` event; repeat is harmless. Allowed for a doctor suspended mid-call. Returns the room |
| `my_consultations()` / `my_workspace_consultations(p_workspace)` | The patient's / doctor's own rows: open ones and the last 30 days, at most 50 |

Calling these directly, without our API, gives nobody a call: only the API holds the LiveKit secret.

### 5.3 Service role only

- All take the consultation row `for update` first, so a late event and the job cannot miss each other.
- `record_consultation_event(p_provider_event_id, p_type, p_room, p_identity, p_connection, p_occurred_at) → jsonb {outcome, close_room}`. Unknown room → `unknown`. Identity matches neither party → `ignored`. Same provider id → `duplicate` (`on conflict do nothing`). Time more than 5 minutes ahead → `ignored`. Otherwise stored → `stored`. `close_room` is true when a `joined` arrives for a closed consultation (and `room_closed_at` is cleared). `room_finished` on a closed consultation sets `room_closed_at`. If the result already exists, recompute (§6.2); if it would differ, keep the result and add reason `late_evidence`.
- `consultation_rooms_to_close(p_limit)` (closed in the last 7 days, a token was issued, not marked) and `mark_consultation_room_closed(p_room)`: the clean-up route only. The partner app never needs the service role. Both join the permitted list in `packages/db/src/admin.ts`.

### 5.4 Staff

`admin_consultation_list(p_filter text)` (`all`, `review`, `live`), needs `partner.doctor.read`. Returns times, status, seconds, result, review reasons, the booking reference and the doctor's public reference. No patient name, no doctor name, no room, no event rows.

### 5.5 Settings (`app_settings`, `on conflict do nothing`)

`online_join_before_minutes` 10 · `online_after_minutes` 15 · `online_min_connected_minutes` 3 · `online_doctor_grace_minutes` 10.

## 6. Timeline and result

### 6.1 Job

`consultations_tick()` by `pg_cron` every minute (`consultations-tick`). Each row is claimed `for update skip locked`, at most 200 per run.
1. Booking cancelled and the consultation not ended → `cancelled`.
2. Not ended, and the window passed or the doctor is no longer approved (reason `doctor_unavailable`) → `ended`, `ended_at` = last moment either person was connected, else the window's end.
3. Ended at least 2 minutes ago with no result → compute and store it.

One bad row is caught, counted and skipped, so it cannot block the rest.

### 6.2 Connected time (`consultation_tally(p_id)`, set arithmetic, so event order never matters)

- **Webhook ranges per side:** for each connection, from its `joined` to its `left`/`aborted`. A connection counts here only if at least one webhook names it. `left` without `joined` → start at its first check-in (none: zero length). No `left` → end at the earliest of the next `room_finished` and the last check-in of that connection + 30 s (with no check-ins: `room_finished`; with neither, zero length).
- **Check-in ranges per side:** from each check-in to the next of that side if within 45 s, otherwise + 30 s.
- Everything is clipped to the join window. Ranges are merged with `range_agg` into a `tstzmultirange`.
- A side uses webhook ranges when it has any, otherwise check-in ranges. Any connection with check-ins but no webhook adds `webhooks_missing`.
- **Waiting ranges:** from each `waiting` event, as for check-ins.
- **Connected** = doctor ∩ patient. **Video** = connected ∩ (either camera on). **Audio** = connected − video. Whole seconds.

### 6.3 Result, first match wins

| # | Situation | Result | Review reason |
|---|---|---|---|
| 1 | connected ≥ minimum | `completed` | — |
| 2 | connected > 0 | `too_short` | `too_short` |
| 3 | admitted, patient never connected | `technical_failure` | `never_connected` |
| 4 | admitted, both connected but never together | `technical_failure` | `never_together` |
| 5 | patient waited or connected, and the doctor never connected | `doctor_absent` | `not_admitted` |
| 6 | patient's waiting overlapped the doctor's connected time at or after `starts_at`, not admitted | `doctor_absent` | `not_admitted` |
| 7 | patient waited, doctor connected, but never at the same time after the start | `patient_absent` if the doctor stayed at least `online_doctor_grace_minutes` after the start, else `doctor_absent` | `missed_each_other` |
| 8 | doctor connected, patient never came | `patient_absent` | `short_wait` if the doctor stayed less than `online_doctor_grace_minutes` after the start |
| 9 | nobody came | `doctor_absent` | `nobody_came` |

Row 3 needs the doctor to have connected; if not, row 5. Extra reasons on any row: `webhooks_missing`, `evidence_differs` (webhook overlap and check-in overlap differ by more than 90 s and 20 %), `late_evidence`. Uncertain evidence is flagged for a person and never blames the patient without a doctor present.

## 7. Packages

| Package | Entry | Content |
|---|---|---|
| `packages/api-contract` (new) | `.` | zod schemas for `/api/v1/consultations/*`, error keys, `createConsultationClient({ baseUrl, fetch, headers })`. No DOM, Node or React: the mobile app uses it unchanged |
| `packages/video` (new) | `.` | `VideoProvider` interface and types. Pure |
| | `./server` | `createLiveKitProvider(config)`, `videoConfigFromEnv` (`VIDEO_PROVIDER=fake`: real passes, no room calls; tests), and the request handlers (§7.2). Throws if loaded in a browser |
| | `./hooks` | `useConsultation`: the steps of one consultation for one person, React only, so the mobile app can use it |
| | `./preview` | `MediaPreview`: the camera and microphone check, without the LiveKit client |
| | `./react` | `CallStage`, loaded with a dynamic import (`livekit-client`, `@livekit/components-react`) |
| | `./csp` | `videoConnectSources(env)`: hosts for the page policy |
| | `./messages` | en and hi strings of `CallStage` |
| `packages/db` | `./api` (new) | `apiClient(request)`: Bearer token **or** cookie session → `{ supabase, token, cookie }`; the app's own gate then checks the person |

Both packages join `transpilePackages` in web and partner, and `packages/video/src` gets an `@source` in each app's `globals.css`.

ESLint: the client side cannot reach the server side: `livekit-server-sdk` is a restricted import everywhere except `packages/video/src/server`, and a unit test walks the import graph of `./react` and `.`.

### 7.1 Provider interface

```ts
interface VideoProvider {
  createRoom(room: string): Promise<void>;                 // idempotent
  createJoinToken(i: { room: string; identity: string }): Promise<{ url: string; token: string; expiresAt: string }>;
  endRoom(room: string): Promise<void>;                    // a missing room is success
  listParticipants(room: string): Promise<{ identity: string; connection: string }[]>;
  verifyWebhook(rawBody: string, authorization: string | null): Promise<VideoEvent | "ignored" | null>; // null = invalid
}
```

LiveKit: room `maxParticipants: 2`, `emptyTimeout: 600`, `departureTimeout: 120` (time to reconnect), no metadata. Token `ttl: 600`, grant `roomJoin`, this `room`, `canPublish`, `canSubscribe`, `canPublishData: false`, `canPublishSources: [camera, microphone]`; no name, metadata, admin or create. The same identity joining again replaces its old connection, so a reconnect never meets a full room. LiveKit receives only the three random strings.

The token limits the first connection only, so ending a call means ending the room: at End, when a check-in finds the call over, when a webhook reports a join on a closed call, and by the daily clean-up (§8).

### 7.2 Handlers

`handleConsultation(action, request, id, { side, auth, provider, log })` → `Response`; actions `state` (GET), `join`, `check-in`, `admit`, `end` (POST). `side` is fixed by the app, never read from the request. Order: flag (`join` and `admit` only, so a live call can always be recorded and ended) → JSON content type and same-origin for cookie callers → auth gate → UUID → body schema → rate limit → database → provider. Errors `{ error: key }`: 400 `invalid_input`, 401 `signed_out`, 403 `not_admitted`, 404 `not_found` (also flag off), 409 for state keys. Rate limit: 120 requests a minute per user over all actions (`consultationPerUser`; a waiting patient makes 12), 429 `rate_limited`, 503 `unavailable`. All `no-store`. Logs hold the action and outcome only.

`join`: RPC first; `waiting` → return it. `ready` → `createRoom`, then `consultation_state` again: if the call ended meanwhile, `endRoom` and answer `ended`; otherwise the token. If LiveKit fails: 503, and the screen retries.

## 8. Routes and pages

| App | Route | Notes |
|---|---|---|
| web | `/api/v1/consultations/[id]/[action]` | side `patient`; cookie or Bearer. `admit`/`end` → 404 |
| web | `/api/webhooks/livekit` | §9 |
| web | `/api/cron/consultation-rooms` | `CRON_SECRET`, daily in `vercel.json`: ends rooms of closed calls still unmarked. Cooperating browsers end them within 30 s; two people who block check-ins could keep a room open until this runs. It may be called every minute where the hosting plan allows |
| web | `/consultations/[id]` | waiting room, call, result |
| web | `/appointments` | "Online consultations" section while the flag is on |
| partner | `/api/v1/consultations/[id]/[action]` | side `doctor`; cookie only |
| partner | `/w/[workspaceId]/doctor/consultations/online/[id]` | doctor's call page |
| partner | `/w/[workspaceId]/doctor/consultations` | the same kind of section at the top |
| admin | `/consultations` | list and filter; times and status; menu item for `partner.doctor.read` |

Headers: `camera=(), microphone=()` stays everywhere except the two call pages, where a later rule in `next.config.ts` sets `(self)` through a new `callMedia` option of `staticHeaders` (geolocation unchanged). Sources: `/consultations/:id`, `/:locale(en|hi)/consultations/:id`; partner `/w/:ws/doctor/consultations/online/:id` and the same with the locale. The CSP adds LiveKit hosts to `connect-src` on those pages only: `wss` and `https` of the host in `LIVEKIT_URL`, and for `*.livekit.cloud` also `*.livekit.cloud` (regions). A browser keeps the policies of the page it loaded first, so **links to a call page are plain `<a>` links (full load)**. `/consultations` joins the patient private prefixes. Signed-out visitors return to `/appointments` (ids never travel in `next`).

Flag `onlineConsultation` (`FLAG_ONLINE_CONSULTATION`, default false). Off: pages 404, sections absent, `join` and `admit` 404; check-ins, state, End, the webhook and the clean-up keep working so a call in progress is still recorded.

Env: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, server only, web and partner (not admin), in `.env.example` (replacing the unused `VIDEO_*` lines) and `turbo.json`, with `VIDEO_PROVIDER` (tests only). Missing → join answers 503.

### 8.1 Screens

**Patient:** "Not for emergencies. In an emergency, call 112." → camera and microphone check → "Join waiting room" → "The doctor will let you in soon" (asks the server every 5 s by calling `join`) → call → "The consultation has ended". Too early: shows the opening time. Camera blocked: says how to allow it, offers audio only.
**Doctor:** "Start" joins the room → a bar "<name> is waiting" with **Admit** → call → **End for both** with a confirmation.
**Call stage:** other person large, self small, microphone, camera and leave buttons ≥ 44 px with visible words; states "connecting", "reconnecting", "the other person is disconnected" in a polite live region; remote audio unlock button when the browser blocks sound. Patient's Leave only disconnects and offers Rejoin. Check-ins start on connect and repeat every 30 s, with the connection id from the room.

## 9. Webhook

`POST /api/webhooks/livekit`, outside the proxy (its matcher skips `/api`) and without session code.

1. Content type must be `application/webhook+json` → else 415. Body over 64 KB → 413. Not configured → 503.
2. `request.text()` unchanged + `Authorization` → `verifyWebhook`. Invalid → 401, nothing stored.
3. Types we do not use, or no event id → 200.
4. `record_consultation_event` → 200 for `stored`, `duplicate`, `unknown`, `ignored`; a database failure → 500 so LiveKit retries.
5. `close_room` → `endRoom`, failure logged only.

## 10. Client checks that are not security

Check-ins come from a browser and can be forged by a party. They fill gaps only when webhooks are missing, and then the result is flagged. Camera state has no webhook, so video/audio seconds are the browsers' word; they decide nothing.

## 11. Privacy

No names, phones, symptoms or booking ids to LiveKit, logs or URLs. Event rows hold times and roles. No recording or transcription code. LiveKit region pinning to India needs a paid plan: an open decision for HCQ before real patients (D4).

## 12. Sample booking

`supabase/sample/online-consultation.sql`, `pnpm db:sample:online`. Refuses unless the Vault secret `app_environment` is `local` or `staging`. Creates "Sample Online Patient" and "Dr Sample Online" (`example.test`) with **one** confirmed online booking starting in 5 minutes (or after the previous sample booking ends), for 30 minutes. Running it again leaves an open one alone, otherwise adds the next. With `-v patient_email= -v doctor_email=` it uses existing staging accounts. Everything says "Sample".

## 13. Tests

pgTAP `54_vid1_consultations.test.sql`: constraints both ways; clinic readers and writers with an online row; overlap with a clinic visit; allow/deny on both tables for patient, other patient, doctor, other doctor, anon, staff, service role; hidden columns; append-only for postgres; every §5.1 refusal (wrong user, early, late at the exact boundaries, unconfirmed, suspended); unadmitted patient; admit rules; duplicate, unknown, late and out-of-order events (same set in two orders → same tally); overlap with reconnects, missing `left`, missing `joined`, check-ins only; each result row; late evidence; job idempotency and bad-row isolation; staff list keys; grant table.
Vitest: provider token claims decoded (room, ttl, grants, no name); real signature accepted, and wrong key, changed body, missing header refused; handlers with the fake provider (order of checks, side fixed, LiveKit down, ended call closes the room); contract schemas; Bearer and cookie auth; CSP and permissions headers; import boundary; screens in each state, en and hi.
Playwright: web and partner journeys with the local database and fake camera for waiting → admit → ended states, axe, 360 and 1280 px. LiveKit itself is replaced at the provider by `VIDEO_PROVIDER=fake`, which is ignored on every Vercel deployment.

The test clean-up helpers in the three apps delete events, consultations, then appointments.

**Real call:** checked by hand on 2027-01-01 with the open-source LiveKit server in Docker (`auto_create: false`, webhooks to the local site): wait, admit, video both ways, camera off, leave, rejoin, reload, end for both. LiveKit Cloud itself is still a manual staging check, because its webhooks need a public address.

## 14. Roll-out

Database → web and partner → admin. In LiveKit: turn off "automatically create rooms", add the webhook URL of the patient site. To undo: flag off; the tables may stay.

## 15. Proposed product-context changes (for the lead)

§24 and D15: video provider is LiveKit. §23: join window 10/15 minutes, minimum 3 minutes. Region decision for D4.

## 16. Review record

2027-01-01, two goldfish reviews (design; code facts). Verdict before changes: not ready. All findings were accepted and are in the text above, except one in part: a room is not force-closed every minute from the database, because that needs `pg_net` and a Vault secret that were not part of the approved plan. The remaining exposure is two consenting people staying in a room after the window; it changes no result.

Main changes: check-ins can never pass as webhook evidence; End has a time rule; a patient who left early is not recorded as the doctor's absence; suspension stops a live call; turning the flag off does not strand one; limits and row locks live in the database; `appointment_book_internal` ignores online rows; sample re-runs do not overlap.
