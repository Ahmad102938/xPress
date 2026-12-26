# D1: The real clinic dashboard

Status: approved by the owner 2026-12-26 ("yss", plus "make sure all of this is responsive across all viewports").
Scope: partner app only (`apps/partner`). No migration, no new database function, no new dependency.

## 1. Why

A real clinic's dashboard shows one "Patient directory" card and a "See appointments" link. To learn how today is
going, whether a doctor can be booked, or whether an invitation is pending, the owner must open five pages. The
dashboard should answer "what is happening and what needs me?" at a glance. Every number and row should open the page
where that thing lives, already filtered.

## 2. Rules

- Real data only, from reads the clinic already has (§4). There are no estimates, trends or sample rows. A card with
  no data says so plainly (hard rule: never fabricate).
- Sample workspaces keep today's `ClinicDashboard` (sample view model). Real clinics get the new `RealClinicDashboard`.
- Owners and clinic admins see it. Front-desk staff never reach the dashboard; `PortalPage` already sends them to
  Appointments.
- There are no patient phone numbers on the dashboard. Patient names appear only in "Next up", which owners and admins
  can already see in the Appointments list.
- Each card loads on its own in its own `<Suspense>`, with a skeleton while loading. A failed card shows "We couldn't
  load this. Try again." with a reload link; the other cards still render.
- Rules stay in the database. Components only add up rows the database returned (counts per status or day) through
  pure functions in `features/clinic-dashboard/summary.ts`, which are unit-tested.

## 3. Layout (top to bottom; one column on phones)

1. **Header** (existing): greeting, clinic name, reference, partner label, approval status.
2. **Needs you**: shown in amber when there are items, otherwise one green "All set" line. Each item is a link (§5).
3. **Today**:
   - four tiles: Visits today, Arrived, Completed, No-show;
   - "Next up": the next 5 visits that are still booked or arrived, starting from now;
   - "This week": 7 day bars with the count written on each bar, plus a total for the 7 days.
4. **Doctors** and **Clinic setup**, side by side from `lg`.
5. **Money** (latest statement) and **Updates** (unread booking notices), side by side from `lg`.

## 4. Data per card (all existing reads, workspace-scoped)

| Card | Read | What it shows | Links to |
|---|---|---|---|
| Today tiles, Next up, This week | `my_workspace_appointment_list(ws,'upcoming',null)` (today plus 6 days, cancelled excluded) | Counts per status for today's IST date; next 5 visits that are booked or arrived with `starts_at ≥ now`; count per IST day | `clinic/appointments`; Next up rows link to `clinic/appointments/<ref>`; a day bar links to its week (`?from=<day>`) |
| Needs you: visits | same list, `needs_attention` | "N visits' times are no longer offered" | `clinic/appointments` |
| Doctors | `my_clinic_doctor_links(ws)` + `my_clinic_doctor_schedules(ws)` | Active count; requests waiting for you (`pending_party` and not sent by us); waiting for HCQ (`pending_hcq`); each active doctor that can't take bookings (`canTakeBookings=false`), with the first reason that applies: no timings (`current=null`), timings waiting for the doctor (`proposed`), no fee (`feePaise=null`), visits switched off (`visitsOff`) | `clinic/doctors`, `clinic/schedule` |
| Clinic setup | `my_clinic_hours`, `my_clinic_profile`, `clinic_team`, `my_listing_status` | Today's hours, or "Closed today"; review state; a pending change request; licence `due_soon` or `expired`; active members and pending invitations; directory status, now one line instead of today's big card | `clinic/schedule`, `clinic/profile`, `clinic/team` |
| Money | `my_clinic_statements(ws)` | Latest statement: week, visits, fees, amount due to HCQ, issued or settled. Empty: "Your first weekly statement appears after your first week of visits." | `earnings` |
| Updates | `my_workspace_notifications(ws)` | Up to 4 unread notices (kind, reference, time); each appointment notice links to its visit | the visit; `notifications` |
| Needs you: other | `my_clinic_profile` (`lifecycle`, licence), `my_clinic_owner_transfer`, links | Clinic paused or closed; owner transfer waiting; licence due soon or expired; doctor requests waiting for you; doctors that can't take bookings | the page that fixes each one |

If a read fails, only its card shows the error. "Needs you" is built from the reads that did load and leaves out
anything it couldn't check. It shows "All set" only when every read it depends on loaded.

## 5. "Needs you" order (most urgent first, at most 6 shown, then "and N more")

1. Clinic closed or paused (`lifecycle.state`). This links to Clinic profile.
2. Owner transfer waiting.
3. Visits whose time is no longer offered.
4. Licence expired, then due soon.
5. Doctor requests waiting for the clinic.
6. Active doctors who can't take bookings, one line per doctor.
7. Profile changes requested by HCQ (`review.state = changes_requested`).

## 6. Responsive and accessible (owner requirement: every viewport)

- Checked at 320, 360, 375, 768, 1024, 1280 and 1536 px. The page never scrolls sideways (`scrollWidth ≤ innerWidth`).
- Tiles: two per row below `sm`, four per row from `sm`. Cards: one column below `lg`, two from `lg`.
- "This week" bars sit in a 7-column grid with day initials and counts. Below 360 px the full day names are kept for
  screen readers and the labels shorten.
- "Next up" rows wrap: time and status on the first line, patient and doctor on the second, on phones. Long names
  truncate with the full text in the accessible name.
- Every number tile and row is one link with a full accessible name, for example "Arrived today: 2". Areas use h2,
  cards use h3. No information is carried by colour alone: amber and green always come with words and an icon.
- Touch targets are at least 44 px; focus rings are visible; the existing colour tokens are used (≥ 4.5:1). No motion
  except the existing skeleton pulse, which is turned off for reduced motion.
- Strings are in `en` and `hi` with the same keys; the Hindi is first-pass and marked TODO-review.

## 7. Files

- `features/clinic-dashboard/summary.ts`: pure summaries (today counts, next up, week bars, doctor readiness, needs-you
  list), with tests.
- `features/clinic-dashboard/*.tsx`: `RealClinicDashboard` and one server component per card, each with
  `<Suspense>`, a skeleton and an error state.
- `app/[locale]/(portal)/w/[workspaceId]/clinic/page.tsx`: real clinics render `RealClinicDashboard`; sample
  workspaces keep the current path.
- The `DirectoryStatusCard` stays available but moves into Clinic setup as a single line on the real dashboard.

## 8. Tests

- Unit: every summary function, including IST day edges and empty or failed reads (no "All set" when a read failed).
- Component: each card renders its numbers and links, its empty state and its error state.
- Journey (partner, local stack): a clinic with an active doctor and a booked visit sees the tiles, Next up and the
  week bar. Clicking through each card lands on the right page. A doctor without timings appears in Needs you. Also
  axe, Hindi, and no sideways scroll at every width in §6.

## 9. Later

- The doctor dashboard gets the same layout (consultations, clinics, timings) as D2.
- Exact counts beyond the 7-day window, and trends, would need database functions. They are not part of D1.

## 10. Rev 1.1: readiness review answers (2026-12-26, builder's calls)

1. **Doctor readiness** comes from the timings read joined to links (`PartnerLink.id = LinkPlace.linkId`; the timings
   read lists active links only). For each active link, the first reason that applies is used:
   - `noTimings`: `current` and `upcoming` are both empty;
   - `waitingForDoctor`: `proposed` is set and there are no current timings;
   - `noFee`: `feePaise` is null;
   - `visitsOff`: `visitsOff` is true;
   - `modeOff`: `modeOffered` is false;
   - `startsLater`: only `upcoming` timings exist (informational, not a Needs-you item);
   - `other`: none of the above apply but `canTakeBookings` is false ("Can't take bookings yet"), which links to
     Doctors.

   Every reason except `startsLater` puts the doctor in Needs you.
2. **The attention check covers the next 7 days only**, and says so: "N visits in the next 7 days need a new time".
   When the list read reports `truncated`, counts show as "N+".
3. **Owner transfer and directory status are best-effort.** Their loaders return null on any failure. A null transfer
   means "nothing to show", and a null directory status means "being checked". "All set" depends only on the
   appointment, profile, links and timings reads. A transfer item links to `clinic/team`. A clinic admin sees it only
   when the database returns it to them.
4. **Errors:** each card calls its loaders through `settle()` (`{ ok: true, data } | { ok: false }`; a throw or a
   null from not_found counts as a failure). On failure the card shows its own error line with a link that reloads
   the page. Cards are async server components, each inside its own `<Suspense>` with a skeleton.
5. **Statuses** use the database values `confirmed` (Booked) and `checked_in` (Arrived). "Next up" lists today's
   `checked_in` visits first ("waiting to be seen"), then `confirmed` visits whose `ends_at` is still ahead, soonest
   first, at most 5 in all.
6. **"Visits today"** counts every visit returned for today's IST date. The upcoming view already leaves out cancelled
   visits, so the count includes completed and no-show visits.
7. **Today's hours:** if `temporarilyClosed.on` and today falls within its dates (`to = null` means open-ended), the
   clinic is closed. Otherwise a special day for today's IST date wins. Otherwise use `weekly[day]`, where day is the
   IST weekday with Monday = 0. "Open today 09:00–18:00" lists breaks as "(break 13:00–14:00)".
8. **Updates:** appointment notices link to their visit; clinic and owner-transfer notices link to `notifications`.
