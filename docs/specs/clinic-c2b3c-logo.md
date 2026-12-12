# C2b-3c: clinic logo, reviewed by HCQ and shown to patients

Status: rev 2 (2026-12-11), review applied (§5 is the build contract and wins over §2-§4); built and tested locally; migration pushed to xPress (2026-12-11, owner approved). Owner decision (2026-12-11): build logos fully (upload, HCQ approval,
shown on clinic cards and the clinic page). Shops are not changed (their logos stay unshown on the web).

## 1. Goal
A clinic owner or clinic admin uploads a logo (JPEG or PNG, ≤ 2 MB); HCQ approves or rejects it like the other
reviewed fields; the approved logo appears on the clinic's card and page on the patient site.

## 2. Storage and data
- **Files reuse `shop_files`** (keyed by `partners.id`, `owner_user_id` = uploader, purpose `logo`, private
  bucket `partner-documents`, path `<uploader>/<uuid>.<jpg|png>`). The existing storage policies already work
  for a clinic record: upload-own (`shop_file_upload_allowed`), read-own (`shop_file_readable`), staff read
  after an audited open (`shop_file_staff_readable`, which checks `partner.<type>.read` by the record's type).
- `clinic_profiles.logo_file_id` → `shop_files(id)` (approved logo; null = none).
- `clinic_change_requests.kind` gains `logo`; `proposed` = `{file_id}`.
- New functions (definer, `search_path = ''`):
  - `start_clinic_logo(p_workspace, p_mime, p_size) returns jsonb` (owner/admin via `clinic_member_lock`): MIME
    `image/jpeg|image/png`, size 1 B-2 MB, the same per-user upload caps and "3 pending files" rule as
    `start_shop_file`; inserts the `shop_files` row; audit `shop_file.upload_started`.
  - `finalize_clinic_logo(p_file)`: the caller's own pending file of a clinic they are an active owner/admin of;
    same checks as `finalize_shop_file` (object exists, MIME matches, size ≤ 2 MB), stores size and version;
    audit `shop_file.uploaded`. The partner action also checks the first bytes (JPEG/PNG signature) as shops do.
  - `request_clinic_change(..., 'logo', {file_id})`: the file belongs to this clinic, is uploaded, intact, not
    already the current logo (`no_change`) and not on another pending request (`invalid_file`).
  - `admin_open_clinic_logo(p_request)` (`partner.clinic.read`): audited open (`shop_file.opened`, subject the
    file) so the admin app can make a 60-second signed link; staff cap `staff_document_opens_per_hour`.
  - Approve (`admin_decide_clinic_change`, `logo` branch): the file must still be intact (`stale_request`
    otherwise); sets `logo_file_id`.
  - `directory_logo(p_reference) returns text` (**service_role only**): the storage path of the approved,
    intact logo of a **listed** clinic, else null.
- `directory_row` (clinic): adds `logo` = first 8 characters of the approved logo file id (a cache key) when
  the logo is intact; nothing otherwise.

## 3. Apps
- Partner Profile → reviewed details: "Logo" row with the current logo preview (own signed link), "Upload a new
  logo" (file picker, client upload to the signed upload link, finalize, then request), pending / rejected
  like the other kinds.
- Admin clinic page: a logo request shows "Open logo" (audited, opens the 60 s link in a new tab) and the
  usual Approve / Reject.
- Web: `GET /api/directory/logo/[reference]` (directory rate limit): looks up the path with `directory_logo`,
  downloads the object with the server-only client and returns the bytes with the stored content type,
  `Cache-Control: public, max-age=300`, `X-Content-Type-Options: nosniff`; 404 otherwise. Clinic cards and the
  clinic page show `<img src="/api/directory/logo/<ref>?v=<logo>" alt="<clinic name> logo">` (fixed size, object
  contain) when `logo` is present; `img-src 'self'` already covers it.

## 4. Tests
pgTAP `28_c2b3c_clinic_logo.test.sql`: start rules (MIME, size, caps), finalize rules (missing object, wrong
MIME), request rules (foreign file, not uploaded, same as current, pending twice), staff open audited and
readable, approve sets the logo, a changed object version → `stale_request`, `directory_logo` only for listed
clinics and only to service_role, directory row `logo`; grants. Unit: route returns 404 for unknown/unlisted;
partner signature check. Journeys: partner uploads and requests; admin opens and approves; the web clinic page
shows the logo.

## 5. Review decisions (rev 2)
- **Bodies redefined from their latest migrations:** kind constraint (+`logo`); `clinic_change_value` (`logo`:
  `{file_id}` uuid text checked by regex before any cast); `clinic_current_value` (`logo` → `{file_id}` of
  `logo_file_id`); `request_clinic_change` (kind whitelist; file checks); `admin_decide_clinic_change` with an
  explicit `elsif kind = 'licence'` and `elsif kind = 'logo'`, and a final `else` that raises `invalid_input`
  (a logo request can never reach the licence branch); `my_clinic_profile` and `admin_clinic_get` (both from
  20261211170000) add `logo` = `{file_id, version}` of the current logo or null.
- **File checks on request and approve:** the file's `partner_id` equals the clinic record, `purpose = 'logo'`,
  `state = 'uploaded'`, intact; approve re-checks intact (`stale_request`). Any active owner/admin may request
  with a file uploaded by another member of the same clinic.
- **Previews for every member** without changing storage policies: `my_clinic_logo_files(p_workspace)`
  (definer, members) returns the storage paths of the current logo and of a pending logo request; the partner
  server signs 60-second links with the server-only client after that check. Removed members get `not_found`.
- **Discard:** `discard_clinic_logo(p_workspace, p_file)` (members; refuses the current logo or a file on a
  pending/approved request with `not_editable`); used after a failed signature check.
- **Web route:** its own limiter `directoryLogoPerIp` (600/min per IP; 429 when limited; on limiter failure the
  route answers 503, never unlimited); reference must match `^CLN-[A-Z2-9]{6}$`; `directory_logo` returns
  `{path, mime}` (declared MIME) only when `partner_listing_reasons` is empty (the directory's "listed" rule)
  and the file is intact; the route refuses bodies over 2 MB and sends `Content-Type` (declared),
  `Content-Disposition: inline`, `Content-Security-Policy: default-src 'none'; sandbox`,
  `X-Content-Type-Options: nosniff`, `Cache-Control: public, max-age=300` (an unlisted clinic's logo may stay
  cached up to 5 minutes: accepted).
- **Admin open:** `admin_open_clinic_logo(p_request)` only for `kind = 'logo'`; writes `shop_file.opened`
  (subject the file, so the existing staff storage read applies); staff cap as shops.
- **Web schema:** `clinicRow.logo: z.string().regex(/^[0-9a-f]{8}$/).optional()`; types regenerated.
- **Deploy order:** database, then admin and partner, then web (older webs drop the unknown `logo` key).
- **Accepted for now (documented):** a removed admin can still upload a pending object for up to 3 hours
  but can never finalize, request or show it; `shop_file.*` audit rows have the file as subject (clinic history
  shows the change request rows instead); an uploader's account deletion follows the existing shop-file rule.
- **Files:** partner actions in `apps/partner/src/features/clinic-team/logo-actions.ts`; core input
  `clinicLogoStartInput` in `packages/core/src/partner/clinic-team.ts`; web route
  `apps/web/src/app/api/directory/logo/[reference]/route.ts`.

## 6. Build notes
- **Previews (changed from §5):** the partner app may not use the server-only key (ESLint ban), so instead of
  server-side signing a new additive storage read policy `clinic_logo_read_member` (helper
  `clinic_logo_readable`) lets an active owner/admin read their own clinic's uploaded logo files; the partner
  server signs 60 s links with the member's session. Shop file policies are unchanged.
- **Image policy:** `buildCsp` gains `storageImages` (adds the Supabase origin to `img-src`, private pages only);
  only the partner clinic profile page passes it. Every other page and app keeps `img-src 'self' data: blob:`.
- The web image route lives outside the proxy (`/api`), so it sets its own headers (tested).
- Test purges clear `clinic_profiles.logo_file_id` before deleting files.
- Results: pgTAP 28 files / 1,532 tests (27 new + grants); partner journeys 37 (1 new: real PNG upload, HCQ
  approval, the image loads); admin journey opens the logo (60 s link, audited) and approves it; web route unit
  tests (404 / 429 / 503 / headers); smoke and web directory pass; lint, typecheck and unit clean.
