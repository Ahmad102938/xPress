# P1 brief (owner's request, condensed faithfully for reviewers)

Phase P1 — Shop partner: registration, profile maintenance and completion. Owner wrote the brief; product
decisions P-1..P-18 are MADE and must not be re-opened by the spec. Technical choices are the author's.

## Scope

IN: (1) shop record created when a shop application is approved; (2) profile: display name, logo/photo,
short description, primary phone, alternate phone, business email; (3) address: verified application
address, read-only, change-request flow; (4) opening hours: weekly with breaks, holidays/special days,
temporary closure, one open/closed calculation; (5) licence/registration tracking: details, expiry status,
renewal upload, staff re-verification; (6) completion checklist + "Submit profile for review" that staff
approve / return with changes / pause; (7) change governance (some edits live, some need staff review);
(8) admin app shop management with audit; (9) in-app notifications; (10) real PartnerPortalData for the
in-scope shop methods.
OUT (no columns, tables, enum values, settings, routes or UI stubs; mention only in one Excluded list):
anything about medicines (ownership, catalogue, stock, availability, prescriptions, dispensing, orders,
fulfilment, pickup, dispatch, delivery); services offered by a shop; earnings/payouts/settlements/tax/bank;
customer requests or patient-facing interaction; public listing, map, search, SEO, coordinates, geocoding,
PostGIS; ratings; chains; shop staff accounts; closing/deleting a shop; erasure; expiry automation jobs;
email sending; phone OTP. Clinic and doctor workspaces untouched. Out-of-scope pages stay as Seed 1 left
them (sample data in non-production, empty in production).
Wording rule: nothing may imply a shop sells/stores/dispenses/delivers/lists medicines or is visible to patients.

## Working rules

No commits/pushes; EGM workflow mandatory; migrations are files only (owner says remote via GitHub Actions
only); additive only (no drop/rename, no RLS changes on existing tables); if an existing function must
change: same signature, CREATE OR REPLACE, tests written before the change; admin_queue_counts and other
called functions keep output keys; Seed 1 resolver keeps working for clinic/doctor/sample; run all suites
before and after each task; legacy-behaviour tests first; backfill only for approved shop applications,
never changes applications, safe to run twice; no new dependencies/env vars/CSP changes.

## Product decisions (made)

P-1 Record on approval atomically; a user may own several shops (each outlet its own application and
record); no chain layer; idempotent re-runnable backfill for existing approved shops.
P-2 Reference "SHP-" + 6 random chars from unambiguous uppercase alphabet, unique, server-generated with
collision retry, never sequential.
P-3 Shop workspace id becomes the shop id; clinic/doctor keep application ids; old /w/<application id>/shop
redirects to the shop id route only if the application belongs to one of the user's own shop records; else not found.
P-4 India only; hours as local time of day in Asia/Kolkata; no timezone columns.
P-5 Per weekday zero or more intervals (breaks are gaps); DB rules: close after open, no overlaps, at most N
intervals per day (setting); weekly closure = day with no intervals; special days (closed or own intervals,
with label); temporary closure (date range or open-ended, optional note); ONE SQL function returns open or
closed at an instant with documented precedence (temporary closure, then special day, then weekly).
P-6 Live + audited: hours, holidays/special days, temporary closure, short description, alternate phone,
business email. Change request + staff review: display name, logo/photo, primary phone, address, licence and
registration details. Approval applies atomically with audit. At most N pending requests per shop (setting).
Request records proposed values, reason, status (pending, approved, rejected, withdrawn), reviewer,
decision reason, timestamps. Rejection and withdrawal always record a reason or owner action.
P-7 Address read-only; change request with new address, reason, optional supporting document; no coordinates.
P-8 Store last_verified_at, set on approval and by admin "record re-verification" with reason. Dashboard
shows "Verified" with date only when set; before that "Registered partner".
P-9 Licence numbers, issue/expiry dates where captured, status (valid, due soon, expired) computed from
expiry and a settings-driven window. Renewal: partner uploads + new expiry; staff review; approval updates
record and last_verified_at. No jobs/emails. Expired does not auto-pause; spec states how it appears to staff.
P-10 Profile states draft, in_review, changes_requested, approved, paused. Submit enabled only when checklist
complete. Staff approve, request changes with reason, or pause/resume with reason. "Approved" = HCQ reviewed;
nothing about visibility. Effective state combines profile state with application status (suspended
application = not active); ONE SQL function returns it.
P-11 Checklist: Shop profile (name + primary phone), Address (verified, read-only, counts as done), Opening
hours (≥1 interval), Documents and licence (required docs present, licence not expired). Photo recommended.
Required steps from app_settings.
P-12 In-app notifications only: per-user table written by server functions (profile approved, changes
requested, paused, resumed, change request decided, licence due soon computed on read). Owner reads and
marks read. No personal data beyond business name. Email outbox can be added later.
P-13 Logo/photo reuses T4 document/storage mechanism; new upload is a change request; malware-scanner
production gate not relaxed.
P-14 Phone stored and displayed; no OTP; "Verify" shown as Soon.
P-15 No hard deletes; FKs to users/applications ON DELETE RESTRICT; spec defines account-deletion behaviour
for a shop owner (no orphaning/silent delete) as a decision for the owner.
P-16 Admin Shops area: tabs Applications (existing queue unchanged), Profiles, Change requests; shop detail
(profile, hours summary, licence status, documents, change requests, history from audit_log). Existing
permission keys partner.shop.read / partner.shop.decide unless justified. Reasons where required; audited.
Queue counts updated additively.
P-17 Real data source for in-scope shop methods only; "Sample data" strip only on pages still using sample
data; forms persist via server actions calling DB functions only; keep Seed 1 UI/routes/nav/components.
P-18 All new strings in en and hi.

## Schema direction (recommendation; deviations must be justified)

Generic partner base record + shop profile table; membership table with only owner rows and an
is_member(record, role) helper (or argue it is over-engineering); all writes via SECURITY DEFINER with empty
search_path and explicit grants; reads via RLS (owner via membership, staff via has_permission); limits
counted inside functions from settings; sensitive actions use the DB recent sign-in check; CHECK constraints
must not leak sensitive values; idempotent migrations, deploy order, rollback per migration; index-backed
bounded admin lists; state expectations at 10k shops.

## Security requirements

Own records only, other ids indistinguishable from missing; no anon; no direct table writes; staff by
permission only; never change owner / impersonate / grant roles; PAN etc. not copied; append-only audit
with actor, action, record id, previous and new state, reason, timestamp (field names and non-sensitive
values only); transitions enforced in DB; concurrency safe.

## Journeys required: 16 (see spec §14). UI preservation section required (design unchanged; screenshots

before/after at 375/768/1280 in en and hi; UI changes table; colour/token guard; a11y not lowered).

## Phase context

P2 public listing/map/search; P3 patient requests; P4 shop staff, closing/deleting, erasure, expiry
automation; P5 earnings/payouts; P6+ medicines. Design P1 for extension without pre-building later phases.
