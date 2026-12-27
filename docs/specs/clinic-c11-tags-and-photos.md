# C11: custom facility tags and clinic photos

- **Status:** rev 2, APPROVED by the owner 2026-12-27 (after goldfish round 1; Q1 decided: audited open).
- **Author:** Ahmad102938 (drafted with Claude)
- **Depends on:** C2a (clinic profile), C2b-3c (clinic logo, `shop_files`), C10a (lifecycle, closed guard, notices), L1 (public directory), UI-R2 (clinic profile layout)

## 1. The problem

A clinic describes itself to patients through:
- a short description;
- fixed lists of facilities (12 options) and accessibility features (7 options);
- one logo.

Two gaps came up when the owner tried the redesigned profile on 2026-12-27:

1. **Facilities outside the list.** Clinics have facilities the fixed lists do not name, for example "Physiotherapy room", "Dental chair" or "Tamil-speaking staff". Today these go into the description, where patients scanning the chips miss them.
2. **No photos.** Patients choosing a clinic want to see the entrance, the waiting area and the consultation room. A clinic can upload only its logo, and there is no gallery on either side.

The logo is not a gap. Upload exists (Registered details → "Upload a new logo"), HCQ approves it, and approved logos show on the patient page and in lists (C2b-3c, S-UI1c). UI-R2 now links to it from the preview.

## 2. Owner decisions (2026-12-27) and the one open question

| # | Question | Decision |
|---|---|---|
| O1 | Do custom tags wait for HCQ? | **No.** They save with "About your clinic" and show at once. |
| O1a | Limits on custom tags | Up to 10 per group, 2–30 characters, blocked-content check (§5.2). |
| O2 | Do photos wait for HCQ? | **No.** They show at once. HCQ can hide one, or hide and delete it. |
| O3 | Gallery size and content | **Up to 8 photos.** Before each upload, the uploader confirms that no patients, other people's faces or documents are visible. |
| O4 | Order of work | This spec, then UI-R2 T4. |
| Q1 | How HCQ staff see clinic photos | **Audited open** (option b below), decided 2026-12-27. Option (a) and its route and policy are not built. |

On O3's "JPEG or PNG up to 5 MB" (changed in rev 2): the clinic can pick a JPEG or PNG photo of up to 15 MB. The browser shrinks it to at most 1600 px on the long side and re-saves it as a JPEG of at most 2 MB before upload. This keeps the patient page light on mobile data, stays under the hosting response limit, and strips hidden location data (EXIF GPS) from phone photos. The clinic sees no difference.

**Q1, staff access to photo bytes** (decided: (b)). Today staff may open a partner's file only through an audited open (D25, SUPABASE.md §11). The one exception (D-3) is a shop's approved logo. Choose one:
- **(a) Inline:** a new D25 exception "D-C11". Staff see clinic photos as thumbnails on the clinic page with no audit row per view, as with shop logos. It needs a storage policy `clinic_photo_read_staff` (`partner.clinic.read`) and a one-line edit to SUPABASE.md §11. Trade-off: fast to check many photos, but a hidden photo that shows a patient can be viewed without a trace.
- **(b) Audited:** each photo opens through `admin_open_clinic_photo` (an audit row `shop_file.opened` and a 60 s link), as `admin_open_clinic_logo` does today. Trade-off: every view is traced, but staff click per photo, which slows the review queue in §6.6.

## 3. Goals

- **G1:** A clinic owner or clinic admin adds up to 10 custom facility tags and up to 10 custom accessibility tags. Patients see them next to the fixed chips.
- **G2:** A clinic owner or clinic admin uploads, reorders and removes up to 8 photos. Patients see them as a gallery on the clinic page.
- **G3:** HCQ staff get an alert for every new photo, mark photos as reviewed, and can hide a photo, hide and delete it, or remove a custom tag, each with a reason. A hidden photo leaves the patient page within about a minute, and the clinic is told why.
- **G4:** Nothing new is public unless the clinic is listed in the directory.

## 4. Non-goals, anti-goals, deferred

- **Non-goals:** photos for doctors or shops; clinic-written captions (alt text is generated: "Photo 2 of Clinic01"); video; cropping; HCQ approval before publishing; translating custom tags; a separate thumbnail file (one 1600 px JPEG serves both, lazy-loaded).
- **Anti-goals:** patient faces or documents staying public because nobody looked; tags making claims ("Verified", "Best clinic") or carrying phone numbers or links; storage URLs in the browser; image location data on the public page.
- **Deferred** (recorded, not built):
  - a patient "Report this photo" link;
  - automatic face and document detection;
  - blocking a re-upload of a hidden image by hash;
  - concurrent tag edits (last save wins, as for the other "About" fields).

## 5. Custom tags

### 5.1 Data

Two columns on `public.clinic_profiles`:
- `custom_facilities text[] not null default '{}'`
- `custom_accessibility text[] not null default '{}'`

Each has a check `cardinality(...) <= 10`, which is a backstop only: the save function checks first and raises the precise error.

### 5.2 Rules: the database is the only enforcer

The new body of `save_clinic_profile` (latest body: c2a `20261211130000_c2a_clinic_team.sql:512`) changes as follows:
- The allowed keys add `custom_facilities` and `custom_accessibility`. Each must be a JSON array of strings, or it is `invalid_input`.
- Each tag is processed in this order:
  1. Unicode NFKC (`normalize(t, NFKC)`).
  2. Trim, and collapse runs of whitespace to one space.
  3. Reject the tag if it contains any character outside letters, marks, digits, space and `- & / ( ) , . '`. This also rejects zero-width and bidi characters (Cf).
  4. Map every Unicode decimal digit to ASCII. Remove spaces, `-` and `.`. If the result holds 5 or more digits in a row, reject (phone numbers).
  5. Lower-case the tag. Reject it if it contains `@`, `http`, `www` or a dot followed by 2–3 letters at the end of a word (links).
  6. Reject the tag if it contains a blocked phrase. English: `verified`, `certified`, `guarantee`, `best`, `no. 1`, `no 1`, `number one`, `#1`, `100%`, `cure`, `free consultation`, `free check`, `free treatment`, `cheapest`, `a-curexpress`, `acurexpress`, `hcq`. Hindi: `सर्वश्रेष्ठ`, `गारंटी`, `इलाज की गारंटी`, `मुफ्त परामर्श`, `मुफ्त जांच`, `नंबर 1`. Matching is a substring match on the lower-cased NFKC text. Single words "free", "top" and "approved" are **not** blocked, so "Step-free entry" and "Top floor lift" pass.
  7. Length 2–30 characters after steps 1–2.
- **Dedupe:**
  - Compare case-insensitively within a group, keeping the first occurrence.
  - Drop a tag that equals a fixed option's key or English label for that group. The labels are copied into the function as a literal list.
  - Duplicates are dropped silently. The 10-tag limit is counted after dedupe.
- **Storage:** tags are stored normalised, in the order entered.
- **Errors:**
  - Any rejected tag raises `invalid_field:custom_facilities` or `invalid_field:custom_accessibility` with errcode 22023, before any update. Tag text never appears in errors or audit.
  - The existing `check_violation` → `invalid_input` mapping stays.
- **Form check:** zod in `packages/core` checks only count (≤ 10) and length (2–30) for instant feedback. The form shows the server's field error under the tag input.
- **Parity:** the blocked phrases and the English option labels live once, in the migration. A Vitest test in `packages/core` (`clinic-tags.test.ts`) reads the c11b migration text and checks it against the same vectors that pgTAP runs. The vectors are the fixtures listed in §8, and they include Hindi.

### 5.3 Partner UI

- Under each chip group comes "Add your own": `ChipsInput` with a new visible counter "3 of 10". At 10 the input is disabled with the hint "Remove one to add another". Enter or comma adds a tag; × removes it.
- Custom tags appear as chips in the preview.

### 5.4 Patient UI

- `directory_row` (detail) gains `custom_facilities` and `custom_accessibility`, present only when non-empty.
- On `/clinics/[reference]` they follow the fixed chips in the same lists. A tag containing Devanagari gets `lang="hi"`.

### 5.5 HCQ

- `admin_clinic_get` (latest: c10b `20261213090100_c10b_owner_transfer.sql:391`) gains fixed and custom tags.
- The admin `/clinics/[id]` page gets a "Facilities" block.
- `admin_remove_clinic_custom_tag(p_partner uuid, p_group text, p_index int, p_reason text)`:
  - checks `clinic_staff_record(p_partner, 'decide')`, `staff_reason_ok` and `staff_action_cap(array['clinic_profile.tag_removed'], 'staff_clinic_decisions_per_hour', 30)`;
  - removes one tag;
  - audits `clinic_profile.tag_removed` with `{group}` only;
  - notifies the owner and admins (`clinic_custom_tag_removed`).

  The reason is stored on a new row in `clinic_tag_removals` (partner, group, removed text, reason, staff, time). RLS is on, there are no grants, and staff read it through `admin_clinic_get`. The clinic sees "HCQ removed a tag: <reason>" under the chip group (through `my_clinic_profile`, latest body c10a `20261212190100_c10a_lifecycle.sql:365`, which gains `custom_*` and `tag_removals` for the last 30 days).

## 6. Clinic photos

### 6.1 Data

- **Enum migration c11a** (enum values only, `add value if not exists`):
  - `shop_file_purpose`: `clinic_photo`;
  - `partner_notification_kind`: `clinic_photo_hidden`, `clinic_custom_tag_removed`.
- **Table `public.clinic_photos`.** RLS is enabled in the same migration, there are no policies, and there is `revoke all … from public, anon, authenticated, service_role`. Columns:

| Column | Definition |
|---|---|
| `id` | `uuid primary key default gen_random_uuid()` |
| `partner_id` | `uuid not null references partners(id) on delete restrict` |
| `file_id` | `uuid not null unique references shop_files(id) on delete restrict` |
| `position` | `smallint not null check (position between 1 and 8)`; no unique index, order is `(position, created_at)` |
| `confirmed_at` | `timestamptz not null`; the time the uploader ticked the confirmation |
| `confirm_version` | `smallint not null default 1`; the wording version of the confirmation |
| `created_by` | `uuid not null references auth.users(id) on delete restrict` |
| `created_at` / `updated_at` | `timestamptz not null default now()`, with the standard `updated_at` trigger |
| `reviewed_at`, `reviewed_by` | set when staff mark it reviewed (or hide it) |
| `hidden_at`, `hidden_by`, `hidden_reason` | all null or all set (check); the reason passes `staff_reason_ok` |
| `removed_at` | set when the clinic removes it |
| `purge_requested_at` | set by a clinic remove or a staff "hide and delete" |
| `bytes_deleted_at` | set by the purge job |
| `purge_claimed_until` | lease for the purge job |

- **Indexes:** `(partner_id)`; `(partner_id, position) where removed_at is null`; `(purge_requested_at) where bytes_deleted_at is null`; `(created_at) where reviewed_at is null and removed_at is null`; `(created_by)`; `(hidden_by)`; `(reviewed_by)`.
- **Triggers:**
  - `clinic_closed_guard('partner_id')`, as on every clinic table (c10a);
  - `reject_mutation` on delete (rows are tombstones);
  - a check trigger that `file_id` is a `shop_files` row of the same `partner_id` with `purpose = 'clinic_photo'`.
- **Visible** means: `removed_at is null and hidden_at is null and bytes_deleted_at is null` and the file is intact (`shop_file_intact`).
- **Slot rule:** at most 8 rows with `removed_at is null`. Hidden photos count; the clinic removes a hidden photo to free its slot.
- **`shop_files_validate`:** a new body (latest: c3b2 `20261212100100_c3b2_doctor_changes.sql:69`) allows only `image/jpeg` and a `.jpg` path for `clinic_photo`.

### 6.2 Functions

All functions below are `security definer`, use `search_path = ''`, and have explicit grants.
- **Clinic functions** use `clinic_member_lock`, which admits owners and clinic admins and refuses front-desk staff. Writes call `clinic_write_cap` and audit with subject `'partner'`.
- **Staff functions** use `clinic_staff_record(p, 'read'|'decide')`, which brings the own-clinic guard. They call `staff_action_cap(..., 'staff_clinic_decisions_per_hour', 30)` and `staff_reason_ok`. Reasons are stored only in the row, never in the audit.

| Function | Who | What |
|---|---|---|
| `start_clinic_photo(p_workspace, p_size int, p_confirmed boolean)` | clinic | Refuses `confirm_required` unless confirmed. Refuses `invalid_file` unless 1 B–2 MB. The MIME is always `image/jpeg`. Uses the same per-user hourly and daily caps as the logo. Refuses `too_many_files` at 3 pending photo uploads per clinic, and `too_many_photos` when 8 slots are used. Creates the `shop_files` row and returns `{id, storage_path, pending_expires_at}`; the action signs the upload URL (`createPartnerUploadUrl`). Audit `shop_file.upload_started`. |
| `finalize_clinic_photo(p_workspace, p_file)` | clinic | As `finalize_clinic_logo`: storage metadata size, version and owner. Marks the file `uploaded`. Creates **no** visible row. |
| `add_clinic_photo(p_workspace, p_file, p_confirmed_at)` | clinic | Called by the action only **after** its magic-byte and dimension check passes. Under the lock it re-checks 8 slots (`too_many_photos`; the action then discards the file). Inserts the row at `max(position)+1`. Audit `clinic_profile.photo_added` `{photo}`. Idempotent per file. |
| `discard_clinic_photo(p_workspace, p_file)` | clinic | Soft-deletes an uploaded or pending file that has no row (as `discard_clinic_logo`). |
| `remove_clinic_photo(p_workspace, p_photo)` | clinic | Sets `removed_at` and `purge_requested_at`. Positions are not renumbered. Audit `clinic_profile.photo_removed`. |
| `move_clinic_photo(p_workspace, p_photo, p_direction text)` | clinic | `'earlier'` or `'later'`: swaps `position` with the neighbour in `(position, created_at)` order among rows with `removed_at is null`, using two single-row updates under the lock (no uniqueness to violate). Audit `clinic_profile.photo_moved`. |
| `my_clinic_photos(p_workspace)` | clinic | Lists rows with `removed_at is null`, in order: `id`, `file_id`, `position`, `hidden` (boolean), `hidden_reason`, `created_at`. Hidden photos come with `file_id = null`, so the clinic sees the reason, not the image. |
| `my_clinic_photo_file(p_workspace, p_photo)` | clinic | `{path, mime}` of a visible or just-added (not hidden) photo of the caller's clinic, for the partner route. |
| `admin_clinic_get` (new body) | staff read | Adds `photos`: all rows, with state, uploader and dates. |
| `admin_mark_clinic_photos_reviewed(p_partner, p_ids uuid[])` | staff decide | Sets `reviewed_at`/`by`. Audit `clinic_profile.photos_reviewed` `{count}`. |
| `admin_hide_clinic_photo(p_photo, p_reason, p_delete boolean)` | staff decide | Sets `hidden_*` and `reviewed_*`; with `p_delete`, also `purge_requested_at`. Audit `clinic_profile.photo_hidden` `{photo, deleted}`. Notifies `clinic_lifecycle_notify(partner, 'clinic_photo_hidden')`: all active owners and admins, `params '{}'`. Text: "HCQ hid one of your clinic photos. Open Clinic profile → Photos to see why." |
| `admin_unhide_clinic_photo(p_photo)` | staff decide | Only when not purged. Clears `hidden_*`. Audit `clinic_profile.photo_unhidden`. No notice. |
| `directory_clinic_photo(p_reference, p_photo)` | service_role | `{path, mime}` of a visible photo of a **listed** clinic (checked through `directory_entry`'s listing rule), else null. |
| `claim_clinic_photo_purge(p_limit int)` / `complete_clinic_photo_purge(p_id)` | service_role | Lease-claim up to `p_limit` rows (`purge_claimed_until = now()+5 min`); then set `bytes_deleted_at` and `shop_files.deleted_at`. |
| `admin_open_clinic_photo(p_photo)` | staff read | **Q1(b) only:** audited `shop_file.opened`, returns the path for a 60 s signed link. |

**Storage policies (c11b):**
- `clinic_photo_read_member` on `storage.objects`, through `clinic_photo_readable(name)`: purpose `clinic_photo`, uploaded, not deleted, not hidden, and the caller is an active owner or clinic admin of that clinic.
- **Q1(a) only:** `clinic_photo_read_staff` through `clinic_photo_staff_readable(name)` (`partner.clinic.read`), not purged.

**Byte deletion:** the daily cron in `apps/web` (`/api/cron/photo-purge`, `CRON_SECRET`, service role, next to `auth-cleanup`) claims rows, deletes the storage objects, and completes them. A failure leaves the lease to expire, and the next run retries. Removed or "hidden and deleted" bytes are therefore gone within a day. Plain hidden photos keep their bytes, because HCQ may unhide them.

### 6.3 Image checks and serving

- **Client** (`photo-actions.ts` and the dialog):
  - decode the chosen file (JPEG or PNG, ≤ 15 MB);
  - draw it on a canvas at a long side of at most 1600 px;
  - export as JPEG at quality 0.82, which strips EXIF;
  - if the result is over 2 MB, retry at 0.7, then refuse.
- **Server action, after finalize:**
  - read the head bytes (`readFileHead`);
  - require the JPEG signature;
  - parse the SOF0/SOF2 header for width and height ≤ 4000;
  - reject a JPEG that still has an APP1 `Exif` segment (bypass guard);
  - on any failure, discard; on success, call `add_clinic_photo`.
- **Routes:** all reuse `downloadLogoImage` (magic bytes and size cap), `logoImageResponse` and `logoNotFound` from `packages/db/src/storage.ts`, with the cap set to 2 MB for photos (a new parameter). Headers: `Content-Security-Policy: default-src 'none'; sandbox`, `nosniff`, and `Cache-Control: private, max-age=60`.
  - **Patient:** `apps/web/src/app/api/directory/photo/[reference]/[photoId]/route.ts`, through `directoryPhoto(reference, photoId)` in `packages/db/src/directory.ts`. A new limiter `directoryPhotoPerIp: { kind: "dir-photo-ip", windowSeconds: 60, max: 600 }` goes in `packages/core/src/auth-limits.ts`, with 429 and 503 as for the logo. URLs use the `clinic_photos.id`, never the file id.
  - **Partner:** `apps/partner/src/app/api/photo/clinic/[workspaceId]/[photoId]/route.ts`, using the member's session through `createReadOnlyClient` and `my_clinic_photo_file`.
  - **Admin (Q1(a)):** `apps/admin/src/app/api/clinics/[id]/photos/[photoId]/route.ts`. With Q1(b), the card's "Open" button calls a server action that returns the 60 s link instead.

### 6.4 Partner UI (clinic profile)

- A full-width "Clinic photos" panel between the form and Registered details.
- **Grid:** up to 8 tiles. Each has "Move earlier" and "Move later" (labelled "Move photo 2 earlier") and "Remove" (with a confirmation).
- **Hidden photo:** a grey tile "Hidden by HCQ: <reason>" with "Remove" only.
- **"Add a photo"** opens a dialog with a `FileDrop` and a required checkbox (version 1): "No patients, other people's faces or documents are visible in this photo." The button is disabled at 8 of 8.
- **Errors** shown, mapped through `PARTNER_ERROR`, which gains the new codes: `confirm_required`, `invalid_file`, `too_many_files`, `too_many_photos`, `rate_limited`, `upload_expired`, `upload_missing`, `not_found`, `not_editable` (closed clinic), `busy`.
- **Empty state:** "No photos yet. Patients see these on your clinic page."
- **Preview:** shows the first 3 visible photos.
- **Notices:** the partner list of notice kinds (`apps/partner/src/features/appointments/data.ts`) gains the two new kinds, with en/hi strings.

### 6.5 Patient UI (`/clinics/[reference]`)

- `directory_row` (detail; latest bp0a `20261225120100_bp0a_reads_and_audit.sql:199`) gains `photos: [{ id: uuid }]` (visible only, in order). The web zod `directoryEntrySchema` (clinic branch) gains `photos`, `custom_facilities` and `custom_accessibility`, all optional; the schema is not strict, so older payloads still parse.
- Under the clinic header comes a strip of up to 8 lazy-loaded thumbnails (alt "Photo 2 of Clinic01").
- Selecting one opens the `@acurexpress/ui` Dialog with the large image, Previous and Next, Escape to close, and focus returned.
- A tile whose image fails to load (hidden in the last minute) is removed. With no photos, nothing shows.

### 6.6 HCQ (`apps/admin` `/clinics/[id]` and the alert bell)

- **"Photos" card:** every photo with its state (new, reviewed, hidden, removed, deleted), uploader and age, plus "Mark all reviewed", "Hide…", "Hide and delete…" and "Unhide". It shows thumbnails under Q1(a), or "Open" buttons under Q1(b).
- **Alert:** a new body of `my_staff_alerts` (latest: p2 `20261209120200_p2_functions.sql:799`, same return shape) adds rows of kind `clinic_photos_new` for callers with `partner.clinic.decide`: one row per clinic with unreviewed visible photos, excluding the caller's own clinic, with `shop_name` = the clinic's name and the count. The shop rows still require `partner.shop.decide`, as today. Target review time: within 1 working day (an HCQ process note, shown on the card as the photo's age).
- **Audit viewer:** `apps/admin/src/config/audit.ts` gains the `clinic_profile.photo_*`, `clinic_profile.photos_reviewed` and `clinic_profile.tag_removed` labels, inside the existing `clinic_profile.` prefix.

## 7. Who can do what (added to `docs/rls-matrix.md`)

| Actor | Tags write | Photos add/move/remove | Photo bytes | Mark reviewed / hide / remove tag | Public |
|---|---|---|---|---|---|
| Owner, clinic admin | yes | yes | own clinic's visible photos | no | — |
| Front desk, other partners | no | no | no | no | — |
| Staff `partner.clinic.read` | — | no | Q1(a) inline, or Q1(b) audited | no | — |
| Staff `partner.clinic.decide` (not their own clinic) | — | no | as above | yes | — |
| Anonymous | — | no | visible photos of listed clinics, web route only | no | tags through `directory_row` |

## 8. Implementation (files)

**Database:**
- **Create** `supabase/migrations/20261228090000_c11a_enums.sql`: the §6.1 enum values.
- **Create** `supabase/migrations/20261228090100_c11b_tags_and_photos.sql`: columns, `clinic_tag_removals`, `clinic_photos`, triggers, indexes, storage policies, the §6.2 functions with grants, and new bodies of `save_clinic_profile`, `my_clinic_profile`, `admin_clinic_get`, `directory_row`, `shop_files_validate` and `my_staff_alerts` (the header lists each source).
- **Create** `supabase/tests/47_c11_tags_and_photos.test.sql`:
  - tag vectors, allowed and denied: blocked phrase en/hi, phone with Devanagari digits and dashes, link, zero-width character, a duplicate of a label, 11th tag, "Step-free entry" allowed;
  - photo flow: start without confirmation, 9th slot, pending cap, front desk, other clinic, removed member;
  - `add` before `finalize`, move earlier/later including the ends, remove frees a slot, a hidden photo still counts;
  - hide by self-clinic staff refused; hide without permission refused; unhide; hide-and-delete blocks unhide;
  - notice rows go to owner and admins; the alert appears and clears on review, hide and remove;
  - purge claim, lease and complete;
  - `directory_row` lists visible photos only; `directory_clinic_photo` null for an unlisted clinic (through `directory_entry`) and refused for anon and authenticated;
  - the storage policy allows and denies.
- **Modify** `supabase/tests/08_function_grants.test.sql` (the `directory_%` service-role count goes 8 → 9, plus the new functions) and `supabase/tests/40_c10a_lifecycle.test.sql` (the workspace function list).
- **Modify** `packages/db/src/database.types.ts`: run `pnpm db:types`.

**Shared:**
- **Modify** `packages/core/src/partner/clinic-team.ts`: custom-tag zod (count and length); update the header comment.
- **Create** `packages/core/src/partner/clinic-tags.test.ts`: migration parity vectors.
- **Modify** `packages/core/src/partner/config.ts`: the new error codes.
- **Modify** `packages/core/src/auth-limits.ts` and its test: `directoryPhotoPerIp`.
- **Modify** `packages/db/src/storage.ts` and its test: a `maxBytes` parameter for `downloadLogoImage`.
- **Modify** `packages/db/src/directory.ts` and its test: `directoryPhoto`, `directoryPhotoAllowed`, and the schema fields.

**Partner** (`apps/partner/src`):
- **Modify** `features/clinic-team/actions.ts` (tags), `data.ts` (tags, removals, `loadClinicPhotos`), `profile-editor.tsx` (tag inputs), `preview.tsx` (tags, photos) and `profile.test.tsx`.
- **Create** `features/clinic-team/photo-actions.ts`, `photos-panel.tsx`, `resize-image.ts` (+ test) and `jpeg-header.ts` (+ test).
- **Modify** `features/portal-shell/ui/chips-input.tsx` (counter, disabled at max) and its test.
- **Modify** `app/[locale]/(portal)/w/[workspaceId]/clinic/profile/page.tsx`.
- **Create** `app/api/photo/clinic/[workspaceId]/[photoId]/route.ts` (+ test).
- **Modify** `features/appointments/data.ts` (notice kinds), `i18n/messages/en.json` and `hi.json`.
- **Modify** `e2e-journeys/portal.spec.ts`: journey C11, covering tags save and show, a rejected tag, upload, move, remove, and hide seen by the clinic.

**Web** (`apps/web`):
- **Modify** `src/features/directory/components/details-page.tsx` (custom chips, gallery) and `directory.test.tsx`.
- **Create** `src/features/directory/components/photo-gallery.tsx`.
- **Create** `src/app/api/directory/photo/[reference]/[photoId]/route.ts` (+ `route.test.ts`).
- **Create** `src/app/api/cron/photo-purge/route.ts` (+ test).
- **Modify** `vercel.json` (a second cron, daily), `src/i18n/messages/en.json` and `hi.json`, and `e2e-auth/directory.spec.ts` (a listed clinic shows tags and a photo; a hidden one 404s).

**Admin** (`apps/admin/src`):
- **Modify** `app/(staff)/clinics/[id]/page.tsx` (Facilities block, Photos card).
- **Create** `features/clinics/photos-card.tsx` and `features/clinics/photo-actions.ts` (mark reviewed, hide, unhide, remove tag), with tests.
- **Modify** `config/audit.ts` and the alert bell's kind labels.
- **Create** under Q1(a) only: `app/api/clinics/[id]/photos/[photoId]/route.ts`.

**Docs:**
- `CLAUDE.md`: C11 sentences in the partner, web and admin rows.
- `docs/rls-matrix.md`: the §7 rows.
- `docs/SUPABASE.md` §11, only under Q1(a): the D-C11 exception, plus a note that clinic photos use the private bucket with byte routes, not the public bucket §11 suggests.
- This spec: "As built".

**Deploy order:** database (c11a, then c11b) → admin and partner → web, plus the cron.
- An older web app ignores the new optional fields.
- An older partner app saves without the tag keys, and `save_clinic_profile` keeps absent keys unchanged.
- Migrations reach the remote only after the owner approves the dry-run list.

## 9. Risks

- **R1, photos public before anyone looks (O2).** A clinic can upload a photo showing a patient or a document. Mitigations:
  1. the recorded, versioned confirmation;
  2. a staff alert on every new photo, with a 1-working-day review target;
  3. hide takes effect within about a minute (60 s private cache; the web drops failed tiles);
  4. "Hide and delete" removes the bytes within a day;
  5. only listed clinics show photos.

  **Residual risk:** exposure between upload and review, up to a working day. Pre-approval (the logo's flow) or delayed publication would close it; see §10. The owner accepts this residual risk with O2.
- **R2, blocked phrases are easy to dodge.** Accepted. HCQ sees tags on the clinic page and can remove one.
- **R3, cost.** About 8 × ≤ 2 MB (typically 200–500 KB after resizing) per clinic. One page view loads at most 8 lazy images, about 1–3 MB when opened in full.
- **R4, privacy in logs.** Audit, alerts and notices carry ids, counts and the clinic reference only: no tag text, reasons or image data. Staff hide reasons stay in the row.
- **R5, the logo is reviewed and photos are not.** Deliberate: the logo identifies the clinic everywhere, while photos show only on its own page.

## 10. Alternatives considered

- **HCQ approval before publishing** (the logo flow). It closes R1 fully, but clinics wait and HCQ needs a queue. Rejected by the owner for v1 (O2).
- **Delayed publication** (shown after N hours unless hidden). It keeps "no queue" and closes most of R1, but clinics see a delay with no clear owner, and it needs a timer state. Not chosen: O2 asked for "show at once". It is the first fallback if R1 bites.
- **Automatic face and document detection.** It needs an outside vendor (patient-adjacent images leaving our systems, cost, data residency in India). Deferred.
- **Supabase image transforms for thumbnails.** Rejected: they serve from the storage host (CSP and hide problems), and client resizing gives one small file anyway.
- **Custom tags in their own table** with per-tag hide. Rejected: `text[]` plus a staff "remove tag" action covers moderation with less schema.
- **One free-text "Other facilities" field.** Rejected: it cannot show as chips and is harder to check.
- **Public signed storage URLs, or the public bucket** (SUPABASE.md §11 suggests a public bucket for clinic photos). Rejected: a public object outlives a hide, and a storage host in the patient CSP widens it. This spec departs from §11 on purpose.

## 11. Stages

- **C11-T1, database:** migrations, pgTAP and types. Stop for the owner's push approval.
- **C11-T2, partner:** tags, photos panel, image checks, route, tests and journey.
- **C11-T3, admin:** Facilities block, Photos card, alert, audit labels (and the Q1(a) route). Built before web, so the hide tool exists before patients see photos.
- **C11-T4, web:** chips, gallery, photo route, purge cron and tests. Then docs, the full gate and the report, then UI-R2 T4.

## 12. As built

**C11-T1, database (2026-12-27, local only):** migrations `20261228090000_c11a_enums.sql` and `20261228090100_c11b_tags_and_photos.sql`; test `supabase/tests/47_c11_tags_and_photos.test.sql` (67 checks); pinned lists updated in `08_function_grants` and `40_c10a_lifecycle`; `docs/rls-matrix.md`; types regenerated. Full suite: 47 files, 2185 checks pass. Small changes from §5-§6:
- `add_clinic_photo(p_workspace, p_file)` takes no confirmation time from the client: `confirmed_at` is the upload start, which `start_clinic_photo` refuses without the confirmation.
- `admin_remove_clinic_custom_tag` names the tag by its exact text, not by its index (a stale admin page cannot remove the wrong tag).
- Allowed tag characters are explicit ranges (ASCII letters and digits, Latin-1/Extended, the Indic blocks U+0900-U+0DFF, space and `- & / ( ) , . '`) rather than Unicode classes, so SQL behaves the same whatever the database locale. Blocked English words match whole words only, so "Secure parking" passes.
- The blocked list exists only in SQL (zod checks count and length), so no zod-SQL parity test is needed. What must stay in step is the English option labels in `clinic_tags_clean` and the partner app's `portal.clinicProfile.{facilities,accessibility}` messages: a partner unit test in T2 reads the migration and compares them.
- `my_staff_alerts` rows of kind `clinic_photos_new` carry the clinic's name in `shop_name` and its record id in `partner_id` (same return shape).

**C11-T2, partner (2026-12-27, local only):** tag inputs under Facilities and Accessibility on the clinic profile (`profile-editor.tsx`, counter, "full" state at 10, HCQ removals listed with their reason) and in the preview; the Clinic photos panel (`photos-panel.tsx`: add with the required confirmation, move earlier/later, remove, hidden tiles show only HCQ's reason); `photo-actions.ts` (start, finish with a server check of the JPEG header: no Exif, sides up to 4000 px, then `add_clinic_photo`; remove; move); the same-origin byte route `/api/photo/clinic/[workspaceId]/[photoId]` (the member's own session, `my_clinic_photo_file`, 2 MB cap, `private, max-age=60`); browser profile `photo` in `prepare-file.ts` (always JPEG, up to 1600 px, up to 2 MB); notice kinds `clinic_photo_hidden` and `clinic_custom_tag_removed`. Tests: `c11.test.tsx` (including the label parity check above), `jpeg-header.test.ts`, the route test, the storage cap test in `packages/db`, and the journey "C11" in `e2e-journeys/portal.spec.ts`; the journey purge also clears `clinic_photos` and `clinic_tag_removals`. Small changes from §6.4:
- A PNG is accepted at the picker but always re-encoded to JPEG in the browser; storage only ever receives `image/jpeg` (`shop_files_validate` refuses anything else).
- The same refusal message covers every tag the database rejects (the database reports the group, not which tag), and it lists the kinds of content that are refused.

**C11-T3, admin (2026-12-27, local only):** `/clinics/[id]` gains a "Clinic photos" card (`features/clinics/components/clinic-photos.tsx`: state in words, uploader, age, audited "Open" with a 60 s link, Mark reviewed, Hide, Hide and delete, Show again) and a "Facilities and accessibility" card (`clinic-facilities.tsx`: fixed options by name, the clinic's own tags marked "added by the clinic" with Remove and a reason, past removals). Actions in `features/clinics/actions.ts` (`openClinicPhoto`, `markClinicPhotosReviewed`, `hideClinicPhoto`, `unhideClinicPhoto`, `removeClinicCustomTag`); data in `data.ts`. Alert kind `clinic_photos_new` leads to `/clinics/<id>#clinic-photos`. Audit filter and labels: the seven `clinic_profile.photo*`/`tag_removed` actions and `shop_file.purged`. Tests: `features/clinics/c11.test.tsx`, `alerts.test.ts`, and the journey "C11" in `e2e-journeys/clinics.spec.ts` (seeded photos reach the alerts, audited open, hide with a reason, mark reviewed, remove a tag, notices sent, reasons absent from the audit, alert cleared). The admin journey purge also clears `clinic_photos` and `clinic_tag_removals`. Small changes from §6.6:
- The admin app has its own English names for the fixed facility options (`clinics.facilities.options`), copied from the partner messages; there is no shared message package for them.
- The photo card has its own wording for `invalid_transition`, `file_unavailable` and `not_found`, because the shared clinic error texts talk about profile reviews and change requests.

**C11-T4, patient site (2026-12-27, local only):** the clinic page shows the clinic's own tags after the fixed ones (Devanagari tags marked `lang="hi"`) and a photo strip under the header (`features/directory/components/photo-gallery.tsx`: lazy thumbnails, a dialog with Previous/Next and the arrow keys, focus back to the opening tile, a tile that fails to load is dropped). The route `app/api/directory/photo/[reference]/[photoId]` reads through `directoryPhoto` (`packages/db/src/directory.ts`: CLN- references and photo ids only, JPEG signature and 2 MB cap checked on the bytes) behind `directoryPhotoPerIp` (600/min). The daily purge is `app/api/cron/photo-purge` (22:00 UTC, after auth-cleanup), with the logic in `purge.ts` taking its calls as arguments; the server-only helpers `claimClinicPhotoPurge`, `removePhotoObjects` and `completeClinicPhotoPurge` are use 7 of `@acurexpress/db/admin`. Tests: `photo-gallery.test.tsx`, both route tests, `packages/db/src/directory-photo.test.ts`, the limiter test, and the clinic details test in `e2e-auth/directory.spec.ts` (tags, photo loads, axe, dialog, a hidden photo answers 404 and drops from the cached page). Small changes from §6.5:
- Labels for the gallery are translated in the server component and passed as props, so no message namespace is added to the browser bundle.
- The purge job takes at most 4 batches of 50 per run; a storage failure leaves the batch leased and nothing completed, so a later run retries.
