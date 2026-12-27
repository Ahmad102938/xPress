-- C11 (docs/specs/clinic-c11-tags-and-photos.md rev 2): custom facility tags, clinic photos (upload, order, remove),
-- HCQ review, hide, unhide, tag removal, the public reads and the purge job. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(67);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'f4700000-0000-4000-8000-000000000001', 'f4710000-0000-4000-8000-000000000001', 'c11.s1@example.test'),
  ('OC', 'f4700000-0000-4000-8000-000000000011', 'f4710000-0000-4000-8000-000000000011', 'c11.oc@example.test'),
  ('AD', 'f4700000-0000-4000-8000-000000000012', 'f4710000-0000-4000-8000-000000000012', 'c11.ad@example.test'),
  ('FD', 'f4700000-0000-4000-8000-000000000013', 'f4710000-0000-4000-8000-000000000013', 'c11.fd@example.test'),
  ('OD', 'f4700000-0000-4000-8000-000000000014', 'f4710000-0000-4000-8000-000000000014', 'c11.od@example.test'),
  ('RV', 'f4700000-0000-4000-8000-000000000021', 'f4710000-0000-4000-8000-000000000021', 'c11.rv@example.test'),
  ('SR', 'f4700000-0000-4000-8000-000000000022', 'f4710000-0000-4000-8000-000000000022', 'c11.sr@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.profiles (id, full_name, email) select id, 'C11 ' || name, email from u where name in ('OC', 'AD', 'FD', 'OD');
-- OD owns clinic D and is also a clinic reviewer (own-clinic guard).
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C11 ' || name, 'active' from u where name in ('S1', 'RV', 'SR', 'OD');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' when 'SR' then 'shop_reviewer' else 'clinic_reviewer' end
from u where name in ('S1', 'RV', 'SR', 'OD');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'RV', 'SR', 'OD');

create temporary table apps (name text primary key, id uuid, owner text) on commit drop;
grant select on apps to authenticated;
insert into apps values ('C', 'f4720000-0000-4000-8000-000000000001', 'OC'), ('D', 'f4720000-0000-4000-8000-000000000002', 'OD');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, description, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, 'clinic', 'submitted', now() - interval '1 day', 1,
  'C11 Test ' || a.name, 'A test clinic description for ' || a.name || ' that is long enough.',
  '+9196710000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c11.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001',
  jsonb_build_object('clinic_registration_number', 'C11-CL-' || a.name, 'owner_admin_name', 'Test Admin', 'applicant_is_owner', true)
from apps a join u on u.name = a.owner;
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OD');

create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$
  select id from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.ref(p_name text) returns text language sql security definer as $$
  select reference from public.partner_listings where application_id = (select id from apps where name = p_name) $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;
reset role;
update public.partners set profile_state = 'approved' where partner_type = 'clinic';
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, 'clinic_registration_certificate', u.id::text || '/c11-' || a.name || '.pdf', 'application/pdf', 100, 100,
  'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner;
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.partner_members (partner_id, user_id, invited_email, role, status, invited_by, invited_at, responded_at)
select pg_temp.pid('C'), id, email, case name when 'AD' then 'clinic_admin' else 'clinic_staff' end, 'active',
  (select id from u where name = 'OC'), now(), now()
from u where name in ('AD', 'FD');

-- Photos: name -> file id, storage path, photo id. pg_temp.upload runs the whole partner flow for the current user
-- (start, the stored object, finalize, add); the stored object stands in for the browser upload.
create temporary table f (name text primary key, file_id uuid, path text, photo uuid) on commit drop;
grant all on f to authenticated;
create function pg_temp.upload(p_name text, p_app text) returns uuid language plpgsql security definer as $$
declare r jsonb; v uuid;
begin
  r := public.start_clinic_photo(pg_temp.app(p_app), 1000, true);
  insert into storage.objects (bucket_id, name, metadata, version)
  values ('partner-documents', r ->> 'storage_path', jsonb_build_object('mimetype', 'image/jpeg', 'size', 1000), 'v1');
  perform public.finalize_clinic_photo(pg_temp.app(p_app), (r ->> 'id')::uuid);
  v := public.add_clinic_photo(pg_temp.app(p_app), (r ->> 'id')::uuid);
  insert into f values (p_name, (r ->> 'id')::uuid, r ->> 'storage_path', v);
  return v;
end $$;
create function pg_temp.ph(p_name text) returns uuid language sql as $$ select photo from f where name = p_name $$;
create function pg_temp.path(p_name text) returns text language sql as $$ select path from f where name = p_name $$;
create function pg_temp.pos(p_name text) returns smallint language sql security definer as $$
  select position from public.clinic_photos where id = (select photo from f where name = p_name) $$;
create function pg_temp.dir_photos(p_app text) returns jsonb language sql security definer as $$
  select coalesce(public.directory_row(pg_temp.app(p_app), true) -> 'photos', '[]'::jsonb) $$;
create function pg_temp.dir_photo(p_app text, p_name text) returns jsonb language sql security definer as $$
  select public.directory_clinic_photo(pg_temp.ref(p_app), pg_temp.ph(p_name)) $$;
create function pg_temp.notices(p_kind text) returns text[] language sql security definer as $$
  select coalesce(array_agg(distinct u.name order by u.name), '{}') from public.partner_notifications n join u on u.id = n.user_id
  where n.kind::text = p_kind $$;
create function pg_temp.alerts() returns bigint language sql as $$
  select count(*) from public.my_staff_alerts(50) where kind = 'clinic_photos_new' $$;
grant execute on all functions in schema pg_temp to authenticated;

select is(public.partner_listing_reasons(pg_temp.app('C')), '{}'::text[], 'clinic C is listed');

-- Custom tags (§5) ------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('AD');
select lives_ok(format($q$select public.save_clinic_profile(%L, '{"custom_facilities":["  Physiotherapy   room ","Dental chair","dental CHAIR","Parking","X-ray"],"custom_accessibility":["Step-free route to lift","Top floor lift"]}')$q$, pg_temp.app('C')),
  'a clinic admin saves custom tags');
select is(public.my_clinic_profile(pg_temp.app('C')) -> 'custom_facilities', '["Physiotherapy room", "Dental chair"]'::jsonb,
  'tags are normalised, duplicates and fixed options dropped, order kept');
select is(public.my_clinic_profile(pg_temp.app('C')) -> 'custom_accessibility', '["Step-free route to lift", "Top floor lift"]'::jsonb,
  '"free" and "top" inside ordinary words are allowed');
select throws_ok(format($q$select public.save_clinic_profile(%L, '{"custom_facilities":["Best clinic in town"]}')$q$, pg_temp.app('C')),
  '22023', 'invalid_field:custom_facilities', 'a claim is refused');
select throws_ok(format($q$select public.save_clinic_profile(%L, '{"custom_accessibility":["कॉल ९८७६५ ४३२१०"]}')$q$, pg_temp.app('C')),
  '22023', 'invalid_field:custom_accessibility', 'a phone number in Devanagari digits is refused');
select throws_ok(format($q$select public.save_clinic_profile(%L, '{"custom_facilities":["मुफ़्त जांच शिविर"]}')$q$, pg_temp.app('C')),
  '22023', 'invalid_field:custom_facilities', 'a Hindi free-check-up claim is refused (nukta ignored)');
select throws_ok(format($q$select public.save_clinic_profile(%L, '{"custom_facilities":["see www.example.com"]}')$q$, pg_temp.app('C')),
  '22023', 'invalid_field:custom_facilities', 'a link is refused');
select throws_ok(format($q$select public.save_clinic_profile(%L, '{"custom_facilities":["zero%swidth"]}')$q$, pg_temp.app('C'), chr(8203)),
  '22023', 'invalid_field:custom_facilities', 'a zero-width character is refused');
select throws_ok(format($q$select public.save_clinic_profile(%L, '{"custom_facilities":["a1","a2","a3","a4","a5","a6","a7","a8","a9","b1","b2"]}')$q$, pg_temp.app('C')),
  '22023', 'invalid_field:custom_facilities', 'an 11th tag is refused');
select throws_ok(format($q$select public.save_clinic_profile(%L, '{"custom_facilities":[1]}')$q$, pg_temp.app('C')),
  'P0001', 'invalid_input', 'tags must be strings');
select is(public.my_clinic_profile(pg_temp.app('C')) -> 'custom_facilities', '["Physiotherapy room", "Dental chair"]'::jsonb,
  'a refused save changes nothing');
select lives_ok(format($q$select public.save_clinic_profile(%L, '{"description":"A friendly neighbourhood clinic."}')$q$, pg_temp.app('C')),
  'a save without tag keys');
select is(jsonb_array_length(public.my_clinic_profile(pg_temp.app('C')) -> 'custom_facilities'), 2, 'keeps the tags');
select pg_temp.as_user('FD');
select throws_ok(format($q$select public.save_clinic_profile(%L, '{"custom_facilities":["Lounge"]}')$q$, pg_temp.app('C')),
  'P0001', 'not_found', 'front-desk staff cannot edit tags');
reset role;
select is(public.directory_row(pg_temp.app('C'), true) -> 'custom_facilities', '["Physiotherapy room", "Dental chair"]'::jsonb,
  'patients see the custom tags at once');

-- Photos: clinic (§6.2) -------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('AD');
select throws_ok(format('select public.start_clinic_photo(%L, 1000, false)', pg_temp.app('C')), 'P0001', 'confirm_required',
  'an upload needs the content confirmation');
select throws_ok(format('select public.start_clinic_photo(%L, 3000000, true)', pg_temp.app('C')), 'P0001', 'invalid_file', 'over 2 MB is refused');
create temporary table s1 on commit drop as select public.start_clinic_photo(pg_temp.app('C'), 1000, true) r;
select throws_ok(format('select public.finalize_clinic_photo(%L, %L)', pg_temp.app('C'), (select r ->> 'id' from s1)), 'P0001', 'upload_missing',
  'finalize needs the stored object');
select throws_ok(format('select public.add_clinic_photo(%L, %L)', pg_temp.app('C'), (select r ->> 'id' from s1)), 'P0001', 'upload_missing',
  'a file that is not finalized cannot become a photo');
select lives_ok(format('select public.discard_clinic_photo(%L, %L)', pg_temp.app('C'), (select r ->> 'id' from s1)), 'an unused upload is discarded');
select pg_temp.as_user('FD');
select throws_ok(format('select public.start_clinic_photo(%L, 1000, true)', pg_temp.app('C')), 'P0001', 'not_found', 'front-desk staff cannot upload');
select pg_temp.as_user('AD');
select ok(pg_temp.upload('P1', 'C') is not null, 'a clinic admin uploads a photo');
select is(public.add_clinic_photo(pg_temp.app('C'), (select file_id from f where name = 'P1')), pg_temp.ph('P1'), 'add is idempotent per file');
select throws_ok(format('select public.discard_clinic_photo(%L, %L)', pg_temp.app('C'), (select file_id from f where name = 'P1')), 'P0001', 'not_editable',
  'a gallery photo cannot be discarded');
reset role;
select is(pg_temp.dir_photos('C'), jsonb_build_array(jsonb_build_object('id', pg_temp.ph('P1'))), 'the photo is public at once');
select is(pg_temp.dir_photo('C', 'P1') ->> 'path', pg_temp.path('P1'), 'the web server can read its storage path');
set local role authenticated;
select pg_temp.as_user('OC');
select ok(public.clinic_photo_readable(pg_temp.path('P1')), 'the owner (not the uploader) may read the photo file');
select is(public.my_clinic_photo_file(pg_temp.app('C'), pg_temp.ph('P1')) ->> 'path', pg_temp.path('P1'), 'the partner route gets its path');
select pg_temp.as_user('FD');
select ok(not public.clinic_photo_readable(pg_temp.path('P1')), 'front-desk staff may not');
select pg_temp.as_user('OD');
select ok(not public.clinic_photo_readable(pg_temp.path('P1')), 'another clinic''s owner may not');
select throws_ok(format('select public.my_clinic_photos(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'another clinic cannot list them');
select ok(pg_temp.upload('DX', 'D') is not null, 'clinic D uploads its own photo');
select pg_temp.as_user('AD');
select pg_temp.upload('P' || n, 'C') from generate_series(2, 8) n;
select throws_ok(format('select public.start_clinic_photo(%L, 1000, true)', pg_temp.app('C')), 'P0001', 'too_many_photos', 'a 9th photo is refused');
select lives_ok(format('select public.move_clinic_photo(%L, %L, ''earlier'')', pg_temp.app('C'), pg_temp.ph('P2')), 'a photo moves earlier');
select is(array[pg_temp.pos('P2'), pg_temp.pos('P1')], array[1, 2]::smallint[], 'the two photos swapped places');
select throws_ok(format('select public.move_clinic_photo(%L, %L, ''earlier'')', pg_temp.app('C'), pg_temp.ph('P2')), 'P0001', 'invalid_transition',
  'the first photo cannot move earlier');
select lives_ok(format('select public.remove_clinic_photo(%L, %L)', pg_temp.app('C'), pg_temp.ph('P2')), 'the clinic removes a photo');
select is((select array_agg((p ->> 'position')::int order by (p ->> 'position')::int) from jsonb_array_elements(public.my_clinic_photos(pg_temp.app('C'))) p),
  array[1, 2, 3, 4, 5, 6, 7], 'places close up after a removal');
select ok(not public.clinic_photo_readable(pg_temp.path('P2')), 'a removed photo is no longer readable');

-- HCQ (§6.6) ------------------------------------------------------------------------------------------
select pg_temp.as_user('SR');
select is(pg_temp.alerts(), 0::bigint, 'a shop reviewer gets no clinic photo alert');
select throws_ok(format('select public.admin_open_clinic_photo(%L)', pg_temp.ph('P1')), 'P0001', 'not_authorised', 'and cannot open a clinic photo');
select pg_temp.as_user('RV');
select is(pg_temp.alerts(), 2::bigint, 'a clinic reviewer is alerted once per clinic with new photos');
select is(public.admin_open_clinic_photo(pg_temp.ph('P1')), pg_temp.path('P1'), 'a clinic reviewer opens a photo (audited)');
select ok(public.shop_file_staff_readable(pg_temp.path('P1')), 'and may read the object for 2 minutes');
select throws_ok(format('select public.admin_hide_clinic_photo(%L, ''short'', false)', pg_temp.ph('P3')), 'P0001', 'reason_required', 'hiding needs a reason');
select lives_ok(format('select public.admin_hide_clinic_photo(%L, ''A patient''''s face is visible'', false)', pg_temp.ph('P3')), 'the reviewer hides a photo');
select ok(not (pg_temp.dir_photos('C') @> jsonb_build_array(jsonb_build_object('id', pg_temp.ph('P3')))) and pg_temp.dir_photo('C', 'P3') is null,
  'a hidden photo leaves the public page');
select is(pg_temp.notices('clinic_photo_hidden'), array['AD', 'OC'], 'the owner and clinic admins are told, front desk is not');
select lives_ok(format('select public.admin_unhide_clinic_photo(%L)', pg_temp.ph('P3')), 'the reviewer unhides it');
select is(pg_temp.dir_photo('C', 'P3') ->> 'path', pg_temp.path('P3'), 'it is public again');
select lives_ok(format('select public.admin_hide_clinic_photo(%L, ''Shows a prescription on the desk'', true)', pg_temp.ph('P4')), 'hide and delete');
select throws_ok(format('select public.admin_unhide_clinic_photo(%L)', pg_temp.ph('P4')), 'P0001', 'invalid_transition', 'a photo marked for deletion cannot come back');
select pg_temp.as_user('OD');
select throws_ok(format('select public.admin_hide_clinic_photo(%L, ''Reviewing my own clinic'', false)', pg_temp.ph('DX')), 'P0001', 'own_record',
  'staff cannot hide photos of their own clinic');
select pg_temp.as_user('RV');
select is(public.admin_mark_clinic_photos_reviewed(pg_temp.pid('C'), array(select photo from f where name like 'P%')), 5,
  'the reviewer marks the remaining new photos of clinic C reviewed');
select is(pg_temp.alerts(), 1::bigint, 'only clinic D is still waiting');
select lives_ok(format('select public.admin_remove_clinic_custom_tag(%L, ''facilities'', ''Dental chair'', ''Please describe actual equipment'')', pg_temp.pid('C')),
  'the reviewer removes a custom tag');
select is(jsonb_array_length(public.admin_clinic_get(pg_temp.pid('C')) -> 'photos'), 8, 'staff see every photo, removed ones included');
select pg_temp.as_user('OC');
select is(public.my_clinic_profile(pg_temp.app('C')) -> 'tag_removals' -> 0 ->> 'reason', 'Please describe actual equipment',
  'the clinic sees why the tag was removed');
select is((select p ->> 'hidden_reason' from jsonb_array_elements(public.my_clinic_photos(pg_temp.app('C'))) p
           where (p ->> 'id')::uuid = pg_temp.ph('P4')), 'Shows a prescription on the desk', 'and why a photo was hidden');
reset role;
select is((select count(*) from public.audit_log where action like 'clinic\_profile.%'
           and (metadata::text like '%prescription%' or metadata::text like '%Dental%' or metadata::text like '%equipment%')), 0::bigint,
  'reasons and tag text never reach the audit');

-- Purge job and grants --------------------------------------------------------------------------------
grant select on f to service_role;
grant execute on all functions in schema pg_temp to service_role;
set local role service_role;
select is((select array_agg(photo_id order by photo_id) from public.claim_clinic_photo_purge(10)),
  (select array_agg(photo order by photo) from f where name in ('P2', 'P4')), 'the job claims the removed and the deleted photo');
select is((select count(*) from public.claim_clinic_photo_purge(10)), 0::bigint, 'claimed rows are leased');
select lives_ok(format('select public.complete_clinic_photo_purge(%L)', pg_temp.ph('P4')), 'the job records a deletion');
reset role;
select ok((select bytes_deleted_at is not null from public.clinic_photos where id = pg_temp.ph('P4'))
          and (select deleted_at is not null from public.shop_files where id = (select file_id from f where name = 'P4')), 'the photo and its file are marked deleted');
select ok(not has_function_privilege('anon', 'public.directory_clinic_photo(text, uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.directory_clinic_photo(text, uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.claim_clinic_photo_purge(integer)', 'execute'), 'public and job reads are service_role only');
insert into public.consents (user_id, consent_type, document_version, granted, source, created_at)
select id, 'partner_listing', 'draft-2026-11', false, 'email', now() + interval '1 second' from u where name = 'OC';
select ok(pg_temp.dir_photo('C', 'P1') is null and public.directory_entry(pg_temp.ref('C')) is null, 'an unlisted clinic shows no photos');

select * from finish();
rollback;
