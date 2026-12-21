# Shop logo previews for the owner (S-UI1b)

Status: approved by owner 2026-12-15 after Goldfish review (2 blocking, 5 should-fix, all addressed below).
Follows S-UI1 (`docs/specs/shop-ui-redesign.md`).

## 1. Problem

A shop owner's logo (one field: "logo or storefront photo"; `shop_file_purpose` has only `'logo'`)
never shows in the partner app. The profile tile and the "How patients see you" preview show the
shop's initial. The cause is data: `my_shop_profile` (`shop_profile_json`) returns the logo's
`file_id` and `state` but never its storage path, so the server cannot sign a preview link.
`shop_files` is not readable by `authenticated`, and docs/SUPABASE.md §8 rule 9 forbids the service
role on a signed-in user's own request.

Clinics solved the same problem in C2b-3c with `my_clinic_logo_files` (`docs/specs/clinic-c2b3c-logo.md`).
Shops need the twin.

## 2. Scope

In scope (decided after review, B1(a)):
- Shop profile page: the photo tile in A. Basic details (current and pending) and the photo in the
  "How patients see you" preview.
- Shop dashboard: a logo beside the identity header.

Out of scope:
- **Sidebar workspace tile and switcher.** These render on every portal page; showing a storage image
  there needs `img-src` for the Supabase storage origin across the whole private portal, which reverses
  the C2b-3c decision to allow it on one page only. A separate security decision for the owner
  (option B1(b)); until then the tile keeps the initial.
- Shop logos on the patient site (`directory_logo` stays clinic-only).
- Shop staff other than the owner (`shop_owner_access` is owner-only).

## 3. Design

### 3.1 Migration (additive, backward compatible)

`supabase/migrations/<timestamp>_s_ui1b_shop_logo_files.sql`. Header in the
`20261207120400_shop_owner_functions.sql` style, with a rollback note: "drop function
public.my_shop_logo_files(uuid); the app falls back to the initial".

```sql
create function public.my_shop_logo_files(p_partner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.shop_owner_access(p_partner);
  return jsonb_build_object(
    'current', (select jsonb_build_object('file_id', f.id, 'path', f.storage_path)
                from public.shop_profiles s join public.shop_files f on f.id = s.logo_file_id
                where s.partner_id = p_partner and f.owner_user_id = (select auth.uid())
                  and public.shop_file_intact(f.id)),
    -- One open change per kind (shop_change_requests_one_open_idx), so at most one row.
    'pending', (select jsonb_build_object('file_id', f.id, 'path', f.storage_path)
                from public.shop_change_requests r join public.shop_files f on f.id = r.file_id
                where r.partner_id = p_partner and r.kind = 'logo' and r.status = 'pending'
                  and f.owner_user_id = (select auth.uid()) and public.shop_file_intact(f.id)));
end;
$$;
comment on function public.my_shop_logo_files(uuid) is 'S-UI1b: for the shop owner: storage paths of the current logo and of a pending logo change, so the partner server can sign 60 s preview links. Returns only files the caller owns, matching the shop_files_read_own storage policy.';
revoke execute on function public.my_shop_logo_files(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_shop_logo_files(uuid) to authenticated;
```

- Access errors are those of `shop_owner_access`: `not_authenticated` without a session; `not_found`
  for a foreign, missing, non-shop or suspended record. A paused shop still gets its paths.
- A pending logo lives in `shop_change_requests.file_id` (not `proposed`, unlike clinics).
- `f.owner_user_id = auth.uid()` ties the result to the storage policy (`shop_file_readable` checks
  the same column), so the function never returns a path the caller could not sign, even if shops
  later get owner transfer.
- Storage policies are unchanged. The carried-over application logo (D17,
  `20261207120600_shop_record_on_approval.sql:96-101`) is a `shop_files` row owned by the same user
  with the application document's path, so it is readable. If that application object is ever replaced,
  `shop_file_intact` fails and the tile falls back to the initial.
- What reaches the browser is a 60 s signed URL (it contains the object path, with the owner's own
  id). Signed URLs are never logged.

### 3.2 CSP (blocker B1)

`apps/partner/src/proxy.ts`: `storageImages` today is `isClinicProfilePath(path)`
(`^/w/[^/]+/clinic/profile/?$`). Replace it with `isLogoPreviewPath(path)` matching
`^/(hi/)?w/[^/]+/(clinic/profile|shop/profile|shop)/?$` (keep the clinic path; follow how the existing
matcher handles the locale prefix). Tests: proxy unit test (each path allowed, `/w/x/shop/hours` and
`/w/x/documents` not), and the `packages/db/src/security/security.test.ts` CSP case stays green.

### 3.3 App (partner)

- `features/shop/logo.ts` (`import "server-only"`): `loadShopLogoPreviews(shopId: string):
  Promise<{ current: string | null; pending: string | null }>`, wrapped in React `cache()` (dashboard
  and profile sign once per request), calling `my_shop_logo_files` with `p_partner: ws.id` for real
  shops only; any error or throw returns nulls. No `"use cache"` on this path (it reads cookies).
- `shop/profile/page.tsx`: pass `logo` to `RealShopProfileForm` and `photoUrl` to `PatientPreviewCard`
  (both props already exist).
- `features/shop/dashboard.tsx` + `features/portal-shell/identity-header.tsx`: new optional
  `logoUrl?: string | null` (shared with clinic and doctor dashboards; absent there), a 48 px rounded
  image beside the greeting.
- Every logo `<img>`: `alt=""` (the shop name is beside it), fixed size, `object-cover`, and an
  `onError` fallback to the initial (client component), since a 60 s link can expire on a long-open page.
- Caption on the profile tile: `url ? photoCurrent : vm.hasPhoto ? photoOnFile : photoNone`.
- No new i18n keys (`photoCurrent`, `photoPending`, `photoOnFile`, `photoNone` exist in en and hi).

### 3.4 Types

`pnpm db:types` regenerates `packages/db/src/database.types.ts`; the loader then uses the typed `rpc`.

## 4. Tests

- **Grants (B2):** `supabase/tests/08_function_grants.test.sql`: add `'my_shop_logo_files'` after
  `'my_shop_hours'` in the P1 array; message "32 functions".
- **pgTAP `supabase/tests/42_s_ui1b_shop_logo.test.sql`** (fixture from `16_shop_changes.test.sql`,
  incl. the `storage.objects` insert):
  1. owner: `current.path` = the profile logo's path;
  2. owner with an open logo change: `pending.path` = that file's path;
  3. after approval (`admin_decide_shop_change(..., 'approve', null)`): `pending` null, `current` = new file;
  4. rejected change and withdrawn change: `pending` null, `current` unchanged;
  5. object version changed: `current` null (`shop_file_intact`, as 16_shop_changes.test.sql:223);
  6. D17 carried-over application logo: returned;
  7. another user: `throws_ok(..., 'P0001', 'not_found')`; suspended shop: `not_found`; paused shop: paths returned;
  8. anon: no execute privilege;
  9. storage side, as the owner's JWT: `select count(*) from storage.objects where bucket_id =
     'partner-documents' and name = <returned path>` = 1.
- **Unit `features/shop/logo.test.ts`** (mock `@acurexpress/db/server`, `@acurexpress/db/storage`):
  RPC error → nulls; RPC throws → nulls; current only; pending only; signing returns null for one entry.
- **Journey J-P14** in `apps/partner/e2e-journeys/shop.spec.ts`: the owner uploads a PNG through
  "Change photo" (as J-P6's `setInputFiles`); the pending thumbnail and "New photo waiting for HCQ
  review" show; staff approve; after reload an `<img>` shows in the profile tile, the preview card and
  the dashboard header; no CSP violation in the console.

## 5. Files

Migration; `packages/db/src/database.types.ts`; `supabase/tests/08_function_grants.test.sql`;
`supabase/tests/42_s_ui1b_shop_logo.test.sql`; `apps/partner/src/proxy.ts` (+ its test);
`features/shop/logo.ts` (+ test); `shop/profile/page.tsx`; `features/shop/profile-form.tsx` (caption,
onError); `features/shop/profile-aside.tsx` (onError); `features/shop/dashboard.tsx`;
`features/portal-shell/identity-header.tsx`; `e2e-journeys/shop.spec.ts`; CLAUDE.md partner row
(CSP scope).

## 6. Rollout

Local: `pnpm db:reset`, `pnpm db:test`, partner unit + journeys. Remote: `supabase db push --dry-run`
must list only this migration; push only after the owner approves. Older deployed apps never call
the function, so the migration is safe before the app deploys.
