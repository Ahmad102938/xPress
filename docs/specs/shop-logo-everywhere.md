# Shop logo everywhere (S-UI1c)

Status: approved by owner 2026-12-15 (rev 2 after Goldfish review: 1 blocking, 12 should-fix, 8 nits, all addressed).
Follows S-UI1b (`docs/specs/shop-logo-preview.md`, pushed 2026-12-15). Owner request
2026-12-15: "make sure it shows at every place: the partner site, the patient side and the admin side".

## 1. Problem

After S-UI1b a shop's logo shows on the partner shop profile and dashboard only. Missing in:
- **Partner:** every `WorkspaceTile` (sidebar, switcher, top bar, bottom nav, `/workspaces` chooser).
- **Patient site:** shop cards, the shop page, and the Home shops map card and overlay
  (`home-shops-map.tsx`). C2b-3c kept shop logos off the web on purpose ("Shops are not changed").
- **Admin:** the shop page shows "Photo: yes/no"; files open only through the audited "Open" flow.

## 2. Decisions (for owner approval)

- **D-1 Product: shop logos become public.** Reverses the C2b-3c "Shops are not changed" decision. A shop's
  current logo (`shop_profiles.logo_file_id`) is shown on its listing like a clinic's. It is set only when HCQ
  approves a logo change, or on approval it is carried over from the application logo (shop-partner-p1 D17;
  note: carried over without a per-document `verified_at` check). A pending logo is never public. Proposed for
  the product context; the project lead records it.
- **D-2 Same-origin byte routes, no wider CSP.** The partner tiles and shop pages and the admin shop page load
  logos from a route on their own origin that streams the bytes (`img-src 'self'` already covers it; no link
  expires). The S-UI1b CSP widening is removed: `isLogoPreviewPath` goes back to the clinic profile only
  (`/^\/w\/[^/]+\/clinic\/profile\/?$/`), which keeps its C2b-3c signed links unchanged.
- **D-3 Admin inline logo: an exception to D25 (SUPABASE.md §11).** D25 says staff file opens are
  download-only, labelled "Not virus-scanned" and audited. For the **current, HCQ-approved logo only**, staff
  with `partner.shop.read` see it inline without an audit row, because it is public listing material.
  Safeguards: magic bytes checked on every serve (JPEG `FF D8 FF`, PNG `89 50 4E 47`), 5 MB cap, sandbox CSP,
  `nosniff`. Pending logos and every other file stay behind the audited "Open" flow. Recorded in SUPABASE.md
  §11 once approved.
- **D-4 Who sees the logo in the partner app:** what the database already allows: a shop's owner
  (`shop_owner_access`), a clinic's owner and clinic admins (`my_clinic_logo_files`). Other roles (clinic
  front desk) and sample workspaces see initials.

## 3. Design

### 3.1 Migration `<ts>_s_ui1c_shop_logo_everywhere.sql` (additive)

1. `directory_logo(p_reference)`: `create or replace` from its C2b-3c body (`language sql`) as the clinic arm
   `union all` a shop arm:
   `select jsonb_build_object('path', f.storage_path, 'mime', f.declared_mime) from public.partner_listings l
   join public.shop_profiles s on s.partner_id = l.partner_id join public.shop_files f on f.id = s.logo_file_id
   where l.reference = p_reference and l.partner_type = 'shop'
   and cardinality(public.partner_listing_reasons(l.application_id)) = 0 and public.shop_file_intact(f.id)`.
   Comment updated ("listed clinic or shop"). Grants unchanged (service_role only).
2. `directory_row(p_application, p_detail)`: `create or replace` from its latest body
   (`20261212090000_c3b1_doctor_verification.sql:355`), adding to the shop branch
   `'logo', case when v_s.logo_file_id is not null and public.shop_file_intact(v_s.logo_file_id) then
   left(v_s.logo_file_id::text, 8) end`. Nothing else changes.
3. `admin_shop_logo(p_partner uuid) returns jsonb` (definer, stable, empty search_path, `authenticated`
   only): `perform public.shop_staff_record(p_partner, 'read')` (as `admin_shop_get`); returns
   `{file_id, path, mime}` of the intact current logo, else null. No audit (D-3).
4. Storage read for staff, current logo only (B1; the `clinic_logo_readable` pattern):
   `shop_logo_staff_readable(p_name text)` (definer, empty search_path, `authenticated` only): true when
   `shop_profiles s join shop_files f on f.id = s.logo_file_id join partners p on p.id = f.partner_id and
   p.partner_type = 'shop'` has `f.storage_path = p_name`, `f.deleted_at is null`, `f.state = 'uploaded'`,
   `public.shop_file_intact(f.id)` and `public.has_permission('partner.shop.read')` (staff session and AAL2
   enforced by `staff_authorised`). Policy `shop_logo_read_staff on storage.objects for select to
   authenticated using (bucket_id = 'partner-documents' and public.shop_logo_staff_readable(name))`.
5. `08_function_grants`: P1 array + `admin_shop_logo`, `shop_logo_staff_readable` (34 functions); the
   storage-helper assertion goes from three to four. `docs/rls-matrix.md`: the new policy.

No service role anywhere new; `apps/admin` keeps its ESLint ban on `@acurexpress/db/admin`.

### 3.2 Patient site (web)

- `packages/db/src/directory.ts`: export `LOGO_REFERENCE = /^(CLN|SHP)-[A-Z2-9]{6}$/`, used by
  `directoryLogo` and the route; `shopRow.logo` like `clinicRow.logo`. (`shopRow` is a plain `z.object`, so
  older webs drop the key: database first is safe.)
- Route `api/directory/logo/[reference]`: `LOGO_REFERENCE`; `SHP-` references 404 when
  `!getFlags().shopNetwork`; rest unchanged (limiter comment updated).
- `listing-card.tsx:55`, `details-page.tsx:133`: condition `row.type !== "doctor" && row.logo`.
- `home-shops-map.tsx`: its `ShopCard` and the overlay tile show the logo (initial/`Store` icon fallback).
- Alt text: existing `directory.logoAlt` on the page; decorative on cards. No new i18n keys anywhere.

### 3.3 Partner

- Route `app/api/logo/[type]/[workspaceId]/route.ts`, `type ∈ {shop, clinic}`, optional `kind=pending`
  (shop only). 404 + `no-store` before any RPC for an unknown type or kind, a non-uuid id or a `sample-` id.
  With the **user's session** (`createClient` from `@acurexpress/db/server`, cookie writes disabled: an
  expired token gives 404, the page proxy refreshes it): `my_shop_logo_files(p_partner)` or
  `my_clinic_logo_files(p_workspace)` (the RPC's `not_found` is the access check; the page gate is bypassed on
  purpose), download `current`/`pending` path with the same session (`shop_files_read_own`,
  `clinic_logo_read_member`), then: size ≤ 5 MB, magic bytes JPEG/PNG, content type from the magic bytes.
  200 headers: `Content-Type`, `Content-Disposition: inline`, `Content-Security-Policy: default-src 'none';
  sandbox`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, max-age=86400` (URLs carry
  `?v=<file id first 8>`, so a new logo is a new URL). Any failure: 404 `no-store`.
- `ShellWorkspace.logoUrl: string | null`, filled in `PortalShell` for non-sample shop/clinic workspaces whose
  role can read it (D-4), from the two RPCs (React `cache()`, per request; no signing):
  `/api/logo/<type>/<id>?v=<8>`. `WorkspaceTile` renders `LogoImage` with a `fallback` (its existing initials),
  in all five places. `LogoImage` gains `fallback?: ReactNode`; doc comment updated.
- `loadShopLogoPreviews` keeps its type but returns route URLs (`/api/logo/shop/<id>?v=…`,
  `…&kind=pending`); callers unchanged; no signing.

### 3.4 Admin

- Route `app/api/shops/[id]/logo/route.ts`: uuid check; staff session `createClient`; `rpc('admin_shop_logo')`
  (the database is the gate: staff, permission, AAL2); download with the staff session (policy 3.1.4); same
  size and magic-byte checks; headers as partner but `Cache-Control: private, no-store` and
  `X-Robots-Tag: noindex, nofollow` (admin-foundation §9.7). Any failure: bare 404 `no-store`.
- Shop page header (`shop-header.tsx:30-35`): the logo replaces the icon when `detail.logo` is set (initial
  fallback). The shops **list** keeps text: `admin_shop_list` is a strict schema and would need the app
  shipped before the database; a later step if wanted.

## 4. Tests

- **pgTAP `43_s_ui1c_shop_logo_everywhere.test.sql`:** `directory_logo` shop path only when listed and intact
  (unlisted, hidden, paused, licence expired, no logo, replaced object → null; pending never), D17 carried-over
  logo served once listed, clinic arm unchanged; `directory_row` shop `logo` key present / absent (none,
  replaced); `admin_shop_logo` shop reviewer gets it, clinic reviewer and non-staff `not_found`, AAL1 refused,
  no session `not_authenticated`, anon and service_role no execute; storage policy: a shop reviewer reads the
  current logo only (pending, replaced, licence file denied), clinic reviewer, non-staff and AAL1 denied;
  grants array.
- **Unit:** web `LOGO_REFERENCE` (SHP/CLN yes; DOC, lowercase no), route flag-off 404, shop row `logo` parse
  good/bad, card and page render a shop logo; partner route (shop, clinic, pending, bad kind/type/id, sample,
  not a member, storage error, wrong magic bytes, > 2 MB → 404 no-store; 200 exact headers; the service-role
  client never imported), `WorkspaceTile` (sample initials; real img src; front desk no img; error → initials),
  `logo.test.ts` rewritten (no signing), `proxy-paths.test.ts` (shop paths refused again); admin route
  (no session, not_found, non-uuid, success headers) and header in both states.
- **Journeys + axe:** J-P14 extended (sidebar tile image loads after approval, 360 and 1280 px); web journey:
  a listed shop's card and page show the logo; admin journey: shop page shows it. Axe zero critical/serious
  on the changed pages.

## 5. Files

Migration; `packages/db/src/database.types.ts`; `supabase/tests/08_function_grants.test.sql`, `43_…`;
`docs/rls-matrix.md`; `docs/SUPABASE.md` §11 (D-3 exception); `packages/db/src/directory.ts`;
`apps/web`: logo route, `listing-card.tsx`, `details-page.tsx`, `home-shops-map.tsx` (+ tests);
`apps/partner`: `app/api/logo/[type]/[workspaceId]/route.ts`, `proxy.ts` (+ `proxy-paths.test.ts`),
`features/portal-shell/{types.ts,portal-shell.tsx,workspace-switcher.tsx}`, `features/shop/{logo.ts,
logo-image.tsx}` (+ tests), `e2e-journeys/shop.spec.ts`; `apps/admin`: `app/api/shops/[id]/logo/route.ts`,
`features/shops/components/shop-header.tsx` (+ tests, journey); CLAUDE.md rows.

## 6. Rollout

Phases, each green on its own: (1) migration + pgTAP + `db:types`; (2) web; (3) partner; (4) admin. Remote:
dry run lists only this migration; push after owner approval; deploy admin and partner, then web. Rollback:
revert the apps; the database changes are additive (drop the policy and two functions; restore the two
redefined functions from their previous migrations).

## 7. Build rulings

- **Size cap 5 MB, not 2 MB** (found while building): shop logos may be up to 5 MB (`start_shop_file`), so a
  2 MB cap would hide legitimate shop logos. All three routes cap at 5 MB (`LOGO_MAX_BYTES`, web included);
  clinic logos are still capped at 2 MB on upload.
- **Read-only session client** (`createReadOnlyClient` in `@acurexpress/db/server`): the partner and admin image
  routes never write cookies (§3.3 "cookie writes disabled").
