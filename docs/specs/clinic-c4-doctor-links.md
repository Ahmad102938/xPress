# C4: doctor-clinic links

Status: rev 2 (2026-12-12), review applied (§8 is the build contract and wins over §2-§7); built and tested locally; migration pushed to xPress 2026-12-12 (owner approved). Phase C4 of `docs/specs/clinic-discovery.md`. PC §5, §21, D6
("either side requests; the other side **and** an admin approve. Ending a link stops new bookings, flags
existing bookings for rescheduling, and keeps history"), Addendum C (membership does not verify). HCQ List 2
defaults: Q-C4.1 invite (the doctor registers and accepts), Q-C4.2 only an HCQ-approved Registered Doctor.

## 1. Goal
A clinic and an independent doctor become linked when one side asks, the other side accepts, and HCQ
approves. Both sides see their links (pending, active, ended) and can end an active link; HCQ sees every link,
approves or rejects accepted requests and can end a link. History is kept. Nothing is public yet (C6 shows the
roster on the clinic page; C5 adds per-link schedules; C7 flags bookings when a link ends).

Non-goals: email invitations to unregistered doctors (the clinic asks the doctor to register first),
clinic-created doctor records, per-link modes or schedules (C5), notifications, public roster (C6).

## 2. Data
`clinic_doctor_links` (RLS on, no grants):
- `id`, `clinic_id` → `partners` (clinic), `doctor_id` → `partners` (independent_doctor)
- `state`: `pending_party` (waiting for the other side), `pending_hcq` (accepted, waiting for HCQ), `active`,
  `declined` (other side said no), `withdrawn` (requester cancelled), `rejected` (HCQ said no), `ended`
- `requested_side` (`clinic` | `doctor`), `requested_by` (user), `requested_at`
- `responded_by`, `responded_at` (the other side's accept or decline)
- `decided_by` (staff), `decided_at`, `decision_reason` (HCQ approve/reject)
- `ended_by`, `ended_at`, `ended_side` (`clinic` | `doctor` | `hcq`), `end_reason`
- Partial unique index: one open or active link per pair (`state in ('pending_party','pending_hcq','active')`).
- Trigger: rows are append-only except the transitions below; no deletes.
- Settings: `clinic_max_doctor_links` (100 open or active per clinic), `doctor_max_clinic_links` (10 per
  doctor), `partner_link_writes_per_hour` (30), `staff_link_decisions_per_hour` (120).

## 3. Transitions
| From | Action | By | To |
|---|---|---|---|
| — | request | clinic owner/admin (doctor reference + registration number) or doctor (clinic reference) | `pending_party` |
| `pending_party` | accept | the other side | `pending_hcq` |
| `pending_party` | decline | the other side | `declined` |
| `pending_party`, `pending_hcq` | withdraw | the requesting side | `withdrawn` |
| `pending_hcq` | approve / reject (reason) | HCQ `partner.clinic.decide` | `active` / `rejected` |
| `active` | end (reason optional for partners, required for HCQ) | either side or HCQ | `ended` |

"Clinic side" = an active owner or clinic admin of the clinic (`clinic_member_lock`). "Doctor side" = the
doctor's own approved record (`doctor_owner_lock`). One person can be on both sides (Q-C3.3: a clinic owner who
is also a doctor); HCQ approval still applies.

## 4. Rules
- **Request by the clinic:** the doctor is found by `DOC-` reference **and** its registration number (case and
  spaces ignored); a mismatch or unknown doctor is `not_found` (no hint which part was wrong: impersonation
  and probing guard). The doctor must be approved with the registration certificate verified
  (`doctor_not_ready`, Q-C4.2).
- **Request by the doctor:** the clinic is found by its `CLN-` reference; it must be an approved clinic
  (`not_found` otherwise).
- `already_linked` when an open or active link exists for the pair; `limit_reached` over the per-clinic or
  per-doctor cap; partner write cap `rate_limited`.
- Accept/decline/withdraw/end check the caller's side and the current state (`not_found` for another party's
  link, `already_decided` for a wrong state). Suspended clinic or doctor: their side gets `not_found`
  (existing access helpers); HCQ decisions on a link with a suspended party → `not_editable`.
- **HCQ:** `partner.clinic.decide`; a staff member who is a member of the clinic or owns the doctor record →
  `own_record`; staff cap. Approve re-checks both parties approved and the doctor's registration certificate
  verified (`stale_request`).
- **Effective:** a link counts (for C5-C7) only while `active`, both applications are approved and the doctor's
  registration certificate is verified (`clinic_doctor_link_live(link)`, internal).
- Audit (subject = the link): `clinic_link.requested`, `.accepted`, `.declined`, `.withdrawn`, `.approved`,
  `.rejected`, `.ended` with `{side}`; the audit viewer accepts the `clinic_link.` prefix.

## 5. Functions (definer, `search_path = ''`, `authenticated` only)
Partner: `request_clinic_doctor_link(p_workspace, p_doctor_reference, p_registration_number)`,
`request_doctor_clinic_link(p_workspace, p_clinic_reference)`, `respond_clinic_doctor_link(p_workspace, p_id,
p_accept boolean)`, `withdraw_clinic_doctor_link(p_workspace, p_id)`, `end_clinic_doctor_link(p_workspace, p_id,
p_reason)` (the workspace decides the side), `my_clinic_doctor_links(p_workspace)` (clinic or doctor
workspace: links with the other party's name, reference, speciality or city, state, dates, who requested,
reasons; no emails, phones or staff names; live flag).
Staff: `admin_link_list(p_state text default null, p_partner uuid default null)` (`partner.clinic.read` or
`partner.doctor.read`; pending HCQ first; up to 200), `admin_decide_clinic_doctor_link(p_id, p_decision,
p_reason)`, `admin_end_clinic_doctor_link(p_id, p_reason)`.

## 6. Apps
- **Partner clinic "Doctors" page** (real workspaces): "Link a doctor" form (doctor reference + registration
  number), incoming requests (Accept / Decline), our requests (Withdraw), active doctors (End link with
  confirmation), past links. Sample workspaces keep the sample roster.
- **Partner doctor "Linked clinics" page** (real): "Link a clinic" (clinic reference), incoming requests,
  own requests, active clinics (End link), past links.
- **Admin:** a "Doctor links" tab beside Clinics (`/clinics/links`), filter by state, Approve / Reject (reason),
  End (reason); the clinic page and the doctor page show that party's links. English only, no word "owner".
- **Web:** nothing in C4.

## 7. Tests
pgTAP `32_c4_links.test.sql`: request both ways; wrong registration number `not_found`; unverified doctor
`doctor_not_ready`; duplicate `already_linked`; caps; accept/decline/withdraw by the wrong side `not_found`;
HCQ approve → active and live; reject needs a reason; own_record; suspended party → not live and HCQ
`not_editable`; end by each side and HCQ; history kept; one person on both sides; audit; grants.
Journeys: clinic requests, doctor accepts, HCQ approves in the admin app, both see the active link, the doctor
ends it.

## 8. Review decisions (rev 2)
- **Migration** `20261212110000_c4_links.sql`; FKs `on delete restrict` (users to `auth.users`, staff columns to
  `staff_members`), indexes on `clinic_id`, `doctor_id`, `(state, requested_at)`; settings seeded `on conflict do
  nothing`; rollback = drop the new table and functions (no existing data changes). Deploy: migration, then
  admin and partner; web unchanged.
- **Rows:** identity and request columns are frozen; each transition writes only its own columns (trigger);
  no deletes. `subject_type` of the audit rows: `clinic_doctor_link`.
- **"Approved"** = the application status `approved` (clinic `profile_state` is ignored in C4; C6 decides public
  visibility). Lookups: `partners.reference = upper(btrim(input))`, right partner type; registration numbers
  compare `upper(regexp_replace(x, '\s', '', 'g'))` on both sides (input 3-60 characters).
- **Probing guard (blocker):** the clinic request returns `jsonb` (`{id}` or `{error: 'not_found'}`) instead
  of raising on a failed lookup, and writes a committed `clinic_link.request_failed` audit row (subject = the
  clinic record). Before the lookup, 10 failed lookups by that clinic in 24 hours
  (`clinic_link_failed_lookups_per_day`) → `rate_limited`. The doctor request (public clinic reference) raises
  `not_found` normally.
- **Locks:** access is checked first without a lock, the other party is found, then `clinic_doctor_pair_lock`
  locks the clinic record, then the doctor record (always this order), then the caller's access is checked again
  and the link row is read `for update`. Staff functions use the same helper.
- **Request order:** access → input (`invalid_input`) → (clinic) failed-lookup cap → lookup (`not_found`) →
  `doctor_not_ready` → pair lock → expire stale pending rows of the pair → `already_linked` (also on a
  unique-index race) → `too_soon` (same side was declined or rejected for this pair in the last 30 days) →
  `limit_reached` → partner write cap (`rate_limited`) → insert. Respond/withdraw/end: access → link lookup
  by id where the caller's party is on the right side (`not_found`) → pair lock → re-read `for update` → state
  (`already_decided`, also for expired) → reason length (≤ 500, `invalid_input`).
- **Expiry:** a `pending_party` request older than 30 days (`partner_link_request_days`) becomes `expired`
  (new state) when any function touches the pair, and reads show it as expired. `pending_hcq` waits for HCQ.
- **Caps** count, per party: active links + `pending_hcq` + the `pending_party` requests that party sent
  (incoming requests never fill someone's cap). Limits 100 per clinic, 10 per doctor.
- **Staff order:** `staff_require('partner.clinic.decide')` → link (`not_found`) → own_record (the staff member
  is an active or invited member of the clinic, or owns the doctor record) → cap (`staff_link_decisions_per_hour`
  over `clinic_link.approved/.rejected/.ended`) → pair lock → re-read → state (`already_decided`) → decision
  (`invalid_input`) → reject reason (`reason_required` unless `staff_reason_ok`) → approve: both parties
  approved (`not_editable`) and the registration certificate verified (`stale_request`). **End** by HCQ works
  whatever the parties' state (G17) and needs a reason.
- **Live** (`clinic_doctor_link_live(clinic_id, doctor_id, state)`, `language sql`, inlinable, never stored):
  `state = 'active'`, both applications `approved`, `doctor_document_verified(doctor app,
  'medical_registration_certificate')`. Verified badge, clinic pause and booking switch are **not** part of it
  (C6/C7 visibility and booking checks). C7 flags bookings when a link stops being live (not only on
  `ended`) and re-checks at hold and confirm. C5 per-link schedules and modes attach to `link.id`: a re-link
  starts empty; history stays with the old link. Partners see only a `bookable` yes/no, never the reason.
- **Payloads:** `my_clinic_doctor_links(p_workspace)` → `{side: 'clinic'|'doctor', links: [{id, state,
  requested_side, sent_by_us, other: {reference, name, speciality?, city?}, requested_at, responded_at,
  decided_at, ended_at, ended_side, end_reason, decision_reason (rejected only), bookable}]}`; order: incoming
  `pending_party`, sent `pending_party`, `pending_hcq`, `active`, then the 20 latest past links. The clinic
  side reads with roles owner and clinic admin. `admin_link_list(p_state, p_partner)` (`partner.clinic.read` or
  `partner.doctor.read`; states validated, `invalid_input`) → rows `{id, state, clinic: {id, reference, name},
  doctor: {id, reference, name, speciality}, requested_side, requested_by, requested_at, responded_at,
  decided_by, decided_at, decision_reason, ended_side, ended_by, ended_at, end_reason, live}`; `pending_hcq`
  first, then newest; at most 200 (stated on the page). Request functions return `{id}`.
- **Audit:** `audit_metadata_visible` (replaced) also shows `side`; `admin_audit_page` (replaced from the C3a
  body) accepts `clinic\_link.%`; the admin audit list adds the 8 actions (incl. `request_failed`).
- **Errors:** core `PARTNER_ERROR` adds `doctor_not_ready`, `already_linked`, `too_soon`; partner shop error
  messages add them; admin clinic errors add `doctor_not_ready`, `already_linked`, `limit_reached`,
  `already_decided`, `stale_request`.
- **Apps:** real clinic/doctor workspaces get new loaders (`features/links`); sample workspaces keep
  `getRoster`/`getLinkedClinics`. The clinic dashboard "pending doctors" count stays as today. Admin: a
  "Doctor links" tab in `ClinicsTabs` at `/clinics/links` (`partner.clinic.read`), and a links list on the
  clinic and doctor pages.
- **Purges:** delete links (trigger paused) before partners in the partner, admin (shop and staff purges),
  web local-db and web directory helpers.
- **Tests added:** probing cap (11th failure `rate_limited`), `too_soon`, expiry, caps per side (incoming not
  counted), `stale_request`, staff end of a suspended party's link, audit `side` visible, wrong prefix.

## 9. Build notes
- The partner "End link" dialog asks for a reason (the database accepts none; the UI asks so the other side
  understands). Staff end and reject need a reason of the staff minimum length.
- `13_p1_legacy` pins the body of `audit_metadata_visible`; its checksum is updated for the added `side` key.
- The C1 journey now expects the real Doctors page for a real clinic (Appointments stays "available soon").
- Results: pgTAP 32 files / 1,674 tests (44 new); partner journeys 40 (1 new: wrong registration number, request,
  accept, HCQ approval, end with reason); admin journeys 36 (1 new: Doctor links tab, approve, end, clinic page
  list); web directory 8; smoke partner 13, admin 10, web 121; lint, typecheck, unit clean (web unit tests failed
  once under heavy machine load, 400/400 on rerun).
