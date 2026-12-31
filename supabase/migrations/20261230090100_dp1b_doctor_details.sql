-- DP1b doctor profile details (docs/specs/doctor-dp1-profile-details.md; §13 is the build contract).
-- Conditions a doctor treats (managed list) and experience: saved by the doctor at once. Education and the
-- registration year: reviewed by HCQ with proof. A first-time fill keeps Verified and booking (DP-1).
-- Replaced (latest live bodies): save_doctor_profile, doctor_change_current, doctor_change_normalise,
-- doctor_change_details, doctor_credentials_changed_since, admin_verify_doctor.
-- The request, decision, own and staff reads are replaced once, in 20261230090200_dp1c.
-- Rollback: a new migration restoring those bodies; the tables and columns may stay.

create table public.conditions (
  slug text primary key check (slug ~ '^[a-z0-9-]{2,60}$'),
  name_en text not null check (char_length(name_en) between 2 and 80),
  name_hi text not null check (char_length(name_hi) between 2 and 80),
  active boolean not null default true,
  sort_order integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.conditions is 'DP1: the managed list of conditions a doctor may say they treat (reference data, no patient data). Changed by migration; retire with active = false. Wording TODO_HCQ, Hindi TODO-review. No API role has any privilege.';
alter table public.conditions enable row level security;
revoke all on public.conditions from public, anon, authenticated, service_role;
create trigger conditions_set_updated_at before update on public.conditions
  for each row execute function public.set_updated_at();

insert into public.conditions (slug, name_en, name_hi, sort_order) values
  ('general-fever', 'Fever', 'बुखार', 10),
  ('cold-and-cough', 'Cold and cough', 'सर्दी और खाँसी', 20),
  ('flu', 'Flu', 'फ़्लू', 30),
  ('weakness-and-fatigue', 'Weakness and fatigue', 'कमज़ोरी और थकान', 40),
  ('headache', 'Headache', 'सिरदर्द', 50),
  ('migraine', 'Migraine', 'माइग्रेन', 60),
  ('high-blood-pressure', 'High blood pressure', 'हाई ब्लड प्रेशर', 70),
  ('low-blood-pressure', 'Low blood pressure', 'लो ब्लड प्रेशर', 80),
  ('diabetes', 'Diabetes', 'डायबिटीज़ (शुगर)', 90),
  ('thyroid-problems', 'Thyroid problems', 'थायरॉइड की समस्या', 100),
  ('high-cholesterol', 'High cholesterol', 'हाई कोलेस्ट्रॉल', 110),
  ('obesity', 'Weight problems', 'वज़न की समस्या', 120),
  ('chest-pain', 'Chest pain', 'सीने में दर्द', 130),
  ('heart-failure', 'Heart failure', 'हार्ट फ़ेलियर', 140),
  ('palpitations', 'Palpitations', 'दिल की धड़कन तेज़ होना', 150),
  ('coronary-artery-disease', 'Coronary artery disease', 'हृदय धमनी रोग', 160),
  ('asthma', 'Asthma', 'अस्थमा (दमा)', 170),
  ('breathing-difficulty', 'Breathing difficulty', 'साँस लेने में तकलीफ़', 180),
  ('copd', 'COPD', 'सीओपीडी', 190),
  ('tuberculosis', 'Tuberculosis', 'टीबी', 200),
  ('allergies', 'Allergies', 'एलर्जी', 210),
  ('acidity', 'Acidity', 'एसिडिटी', 220),
  ('stomach-pain', 'Stomach pain', 'पेट दर्द', 230),
  ('constipation', 'Constipation', 'कब्ज़', 240),
  ('diarrhoea', 'Diarrhoea', 'दस्त', 250),
  ('liver-problems', 'Liver problems', 'लिवर की समस्या', 260),
  ('jaundice', 'Jaundice', 'पीलिया', 270),
  ('piles', 'Piles', 'बवासीर', 280),
  ('hernia', 'Hernia', 'हर्निया', 290),
  ('gallstones', 'Gallstones', 'पित्त की पथरी', 300),
  ('kidney-stones', 'Kidney stones', 'गुर्दे की पथरी', 310),
  ('kidney-disease', 'Kidney disease', 'गुर्दे की बीमारी', 320),
  ('urinary-infection', 'Urinary infection', 'पेशाब का संक्रमण', 330),
  ('prostate-problems', 'Prostate problems', 'प्रोस्टेट की समस्या', 340),
  ('back-pain', 'Back pain', 'कमर दर्द', 350),
  ('neck-pain', 'Neck pain', 'गर्दन दर्द', 360),
  ('joint-pain', 'Joint pain', 'जोड़ों का दर्द', 370),
  ('arthritis', 'Arthritis', 'गठिया', 380),
  ('fractures', 'Fractures', 'हड्डी टूटना', 390),
  ('sports-injuries', 'Sports injuries', 'खेल की चोटें', 400),
  ('acne', 'Acne', 'मुँहासे', 410),
  ('eczema', 'Eczema', 'एक्ज़िमा', 420),
  ('psoriasis', 'Psoriasis', 'सोरायसिस', 430),
  ('fungal-infection', 'Fungal skin infection', 'त्वचा का फंगल संक्रमण', 440),
  ('hair-loss', 'Hair loss', 'बाल झड़ना', 450),
  ('pregnancy-care', 'Pregnancy care', 'गर्भावस्था की देखभाल', 460),
  ('irregular-periods', 'Irregular periods', 'अनियमित माहवारी', 470),
  ('pcos', 'PCOS', 'पीसीओएस', 480),
  ('menopause-care', 'Menopause care', 'रजोनिवृत्ति की देखभाल', 490),
  ('fertility-concerns', 'Fertility concerns', 'गर्भधारण में कठिनाई', 500),
  ('newborn-care', 'Newborn care', 'नवजात की देखभाल', 510),
  ('child-growth', 'Child growth and nutrition', 'बच्चे का विकास और पोषण', 520),
  ('vaccination', 'Vaccination', 'टीकाकरण', 530),
  ('ear-pain', 'Ear pain', 'कान दर्द', 540),
  ('hearing-problems', 'Hearing problems', 'सुनने की समस्या', 550),
  ('sinus-problems', 'Sinus problems', 'साइनस की समस्या', 560),
  ('throat-infection', 'Throat infection', 'गले का संक्रमण', 570),
  ('eye-infection', 'Eye infection', 'आँख का संक्रमण', 580),
  ('cataract', 'Cataract', 'मोतियाबिंद', 590),
  ('vision-problems', 'Vision problems', 'नज़र की समस्या', 600),
  ('tooth-pain', 'Tooth pain', 'दाँत दर्द', 610),
  ('gum-problems', 'Gum problems', 'मसूड़ों की समस्या', 620),
  ('anxiety', 'Anxiety', 'घबराहट (एंग्ज़ायटी)', 630),
  ('depression', 'Depression', 'डिप्रेशन (अवसाद)', 640),
  ('sleep-problems', 'Sleep problems', 'नींद की समस्या', 650),
  ('epilepsy', 'Epilepsy', 'मिर्गी', 660),
  ('stroke-care', 'Stroke care', 'लकवा (स्ट्रोक) की देखभाल', 670);

create table public.doctor_conditions (
  partner_id uuid not null references public.partners (id) on delete restrict,
  condition_slug text not null references public.conditions (slug) on delete restrict,
  position smallint not null check (position between 1 and 12),
  created_at timestamptz not null default now(),
  primary key (partner_id, condition_slug),
  unique (partner_id, position)
);
comment on table public.doctor_conditions is 'DP1: conditions a doctor says they treat, in their order (self-declared, not checked by HCQ). The whole list is replaced on save. No API role has any privilege.';
create index doctor_conditions_slug_idx on public.doctor_conditions (condition_slug);
alter table public.doctor_conditions enable row level security;
revoke all on public.doctor_conditions from public, anon, authenticated, service_role;

create table public.doctor_experience (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  position smallint not null check (position between 1 and 10),
  role text not null check (char_length(role) between 2 and 80),
  place text not null check (char_length(place) between 2 and 120),
  start_year smallint not null check (start_year between 1940 and 2100),
  end_year smallint check (end_year between 1940 and 2100),
  created_at timestamptz not null default now(),
  unique (partner_id, position),
  check (end_year is null or end_year >= start_year)
);
comment on table public.doctor_experience is 'DP1: a doctor''s work history (self-declared, not checked by HCQ; end_year null = present). The whole list is replaced on save. No API role has any privilege.';
alter table public.doctor_experience enable row level security;
revoke all on public.doctor_experience from public, anon, authenticated, service_role;

create table public.doctor_education (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  position smallint not null check (position between 1 and 10),
  degree text not null check (char_length(degree) between 2 and 120),
  institution text not null check (char_length(institution) between 2 and 120),
  start_year smallint check (start_year between 1940 and 2100),
  end_year smallint not null check (end_year between 1940 and 2100),
  request_id uuid not null references public.doctor_change_requests (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (partner_id, position),
  check (start_year is null or end_year >= start_year)
);
comment on table public.doctor_education is 'DP1: completed degrees HCQ approved against a proof. Written only by admin_decide_doctor_change, which replaces the list; history is in doctor_change_requests. No API role has any privilege.';
create index doctor_education_request_idx on public.doctor_education (request_id);
alter table public.doctor_education enable row level security;
revoke all on public.doctor_education from public, anon, authenticated, service_role;

alter table public.doctor_profiles
  add column registration_year smallint check (registration_year between 1940 and 2100),
  add column photo_file_id uuid references public.shop_files (id) on delete restrict,
  add column photo_removed_at timestamptz,
  add column photo_removed_reason text check (photo_removed_reason is null or char_length(photo_removed_reason) between 1 and 500);
comment on column public.doctor_profiles.registration_year is 'DP1: approved by HCQ with the registration. Not in type_details, which applicants can write directly.';
comment on column public.doctor_profiles.photo_file_id is 'DP1: the approved public photo (shop_files, purpose doctor_photo).';
comment on column public.doctor_profiles.photo_removed_reason is 'DP1: why HCQ removed the photo; shown to the doctor, never audited; cleared by the next approved photo.';
create index doctor_profiles_photo_idx on public.doctor_profiles (photo_file_id) where photo_file_id is not null;

alter table public.doctor_change_requests drop constraint doctor_change_requests_kind_check;
alter table public.doctor_change_requests add constraint doctor_change_requests_kind_check
  check (kind in ('name', 'registration', 'qualifications', 'consult_mode', 'education', 'photo'));

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------
create function public.doctor_public_text(p_value jsonb, p_hi integer)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_t text;
  v_low text;
  v_from text := (select string_agg(chr(b + d), '' order by b, d)
                  from unnest(array[2406, 2534, 2662, 2790, 2918, 3046, 3174, 3302, 3430, 3558]) b, generate_series(0, 9) d);
begin
  if p_value is null or jsonb_typeof(p_value) <> 'string' then
    return null;
  end if;
  v_t := btrim(regexp_replace(normalize(p_value #>> '{}', NFKC), '\s+', ' ', 'g'));
  v_low := lower(v_t);
  if char_length(v_t) not between 2 and p_hi
     or v_t ~ '[^A-Za-z0-9 &/(),.''\u00C0-\u024F\u0900-\u0DFF-]'
     or regexp_replace(translate(v_t, v_from, repeat('0123456789', 10)), '[\s.-]', '', 'g') ~ '[0-9]{5}'
     or v_low ~ '(http|www\.|\.(com|in|org|net)(\s|$))'
     or v_low ~ '(verified|a-?curexpress|\mhcq\M)' then
    return null;
  end if;
  return v_t;
end;
$$;
comment on function public.doctor_public_text(jsonb, integer) is 'DP1: internal. A trimmed public text of 2..p_hi characters (Latin and Indic letters, digits, simple punctuation), or null when it is not a string or carries a phone number, link or verification wording.';

-- One canonical form, so equal lists compare equal: all four keys, newest first.
create function public.doctor_entries_clean(p_kind text, p_value jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_error text := 'invalid_field:' || p_kind;
  v_a text := case p_kind when 'education' then 'degree' else 'role' end;
  v_b text := case p_kind when 'education' then 'institution' else 'place' end;
  v_now integer := extract(year from public.ist_today())::integer;
  v_e jsonb;
  v_key text;
  v_ta text;
  v_tb text;
  v_s integer;
  v_n integer;
  v_out jsonb := '[]'::jsonb;
begin
  if p_kind not in ('education', 'experience') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_value is null or jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) > 10 then
    raise exception '%', v_error using errcode = '22023';
  end if;
  for v_e in select value from jsonb_array_elements(p_value) loop
    if jsonb_typeof(v_e) <> 'object' or exists (select 1 from jsonb_object_keys(v_e) k where k not in (v_a, v_b, 'start_year', 'end_year')) then
      raise exception '%', v_error using errcode = '22023';
    end if;
    foreach v_key in array array['start_year', 'end_year'] loop
      if coalesce(jsonb_typeof(v_e -> v_key), 'null') <> 'null'
         and (jsonb_typeof(v_e -> v_key) <> 'number' or v_e ->> v_key !~ '^[0-9]{4}$'
              or (v_e ->> v_key)::integer not between 1940 and v_now) then
        raise exception '%', v_error using errcode = '22023';
      end if;
    end loop;
    v_ta := public.doctor_public_text(v_e -> v_a, case p_kind when 'education' then 120 else 80 end);
    v_tb := public.doctor_public_text(v_e -> v_b, 120);
    v_s := (v_e ->> 'start_year')::integer;
    v_n := (v_e ->> 'end_year')::integer;
    if v_ta is null or v_tb is null or v_n < v_s
       or (p_kind = 'education' and v_n is null) or (p_kind = 'experience' and v_s is null) then
      raise exception '%', v_error using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object(v_a, v_ta, v_b, v_tb, 'start_year', v_s, 'end_year', v_n));
  end loop;
  if (select count(*) <> count(distinct lower(x::text)) from jsonb_array_elements(v_out) x) then
    raise exception '%', v_error using errcode = '22023';
  end if;
  return (select coalesce(jsonb_agg(x order by (x ->> 'end_year')::integer desc nulls first,
            (x ->> 'start_year')::integer desc nulls last, lower(x ->> v_a), lower(x ->> v_b), x::text), '[]'::jsonb)
          from jsonb_array_elements(v_out) x);
end;
$$;
comment on function public.doctor_entries_clean(text, jsonb) is 'DP1: internal. Checks and normalises an education or experience list (0-10 entries, years 1940 to this IST year, no duplicates), newest first.';

create function public.doctor_education_json(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('degree', e.degree, 'institution', e.institution, 'start_year', e.start_year,
           'end_year', e.end_year) order by e.position), '[]'::jsonb)
  from public.doctor_education e where e.partner_id = p_partner;
$$;
create function public.doctor_experience_json(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('role', e.role, 'place', e.place, 'start_year', e.start_year,
           'end_year', e.end_year) order by e.position), '[]'::jsonb)
  from public.doctor_experience e where e.partner_id = p_partner;
$$;

-- The one place that decides whether an approved change ends Verified and switches bookings off (Addendum B step 6, DP-1).
create function public.doctor_change_ends_verification(p_kind text, p_previous jsonb, p_proposed jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'name' then true
    when 'qualifications' then true
    when 'registration' then not (
      p_previous ->> 'registration_year' is null and p_proposed ->> 'registration_year' is not null
      and btrim(p_previous ->> 'registration_number') is not distinct from btrim(p_proposed ->> 'registration_number')
      and btrim(p_previous ->> 'state_council') is not distinct from btrim(p_proposed ->> 'state_council'))
    when 'education' then coalesce(jsonb_array_length(p_previous -> 'entries'), 0) > 0
    else false end;
$$;
comment on function public.doctor_change_ends_verification(text, jsonb, jsonb) is 'DP1 (DP-1): internal. True when approving this change ends Verified and bookings: every credential change except a first-time registration year (same number and council) or a first-time education list. Photo and consultation mode never do.';

revoke execute on function public.doctor_public_text(jsonb, integer) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_entries_clean(text, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_education_json(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_experience_json(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_change_ends_verification(text, jsonb, jsonb) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Replaced bodies (grants are kept by create or replace)
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.doctor_credentials_changed_since(p_partner uuid, p_since timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.doctor_change_requests r where r.partner_id = p_partner and r.status = 'approved'
                 and public.doctor_change_ends_verification(r.kind, r.previous, r.proposed)  -- DP1
                 and r.decided_at > p_since);
$function$;
CREATE OR REPLACE FUNCTION public.admin_verify_doctor(p_partner uuid, p_agreement_version text, p_signed_on date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_d public.doctor_profiles%rowtype;
  v_missing text[];
  v_until date;
  v_version text := btrim(coalesce(p_agreement_version, ''));
  v_id uuid;
begin
  v_p := public.doctor_staff_record(p_partner);
  if (select a.status from public.partner_applications a where a.id = v_p.application_id) <> 'approved' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  v_missing := public.doctor_missing_checks(v_p.application_id);
  if cardinality(v_missing) > 0 then
    raise exception 'checklist_incomplete' using errcode = 'P0001', detail = array_to_string(v_missing, ',');
  end if;
  -- C3b-2: an uploaded, intact agreement that this reviewer opened; no credential change waiting.
  select * into v_d from public.doctor_profiles where partner_id = p_partner;
  if v_d.agreement_file_id is null or not public.shop_file_intact(v_d.agreement_file_id) then
    raise exception 'agreement_missing' using errcode = 'P0001';
  end if;
  if not public.staff_opened_file(v_d.agreement_file_id) then
    raise exception 'agreement_not_opened' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.doctor_change_requests r where r.partner_id = p_partner and r.status = 'pending'
             and r.kind in ('name', 'registration', 'qualifications', 'education')) then
    raise exception 'change_pending' using errcode = 'P0001';
  end if;
  if char_length(v_version) not between 1 and 40 then
    raise exception 'invalid_field:agreement_version' using errcode = '22023';
  end if;
  if p_signed_on is null or p_signed_on > public.ist_today() then
    raise exception 'invalid_field:signed_on' using errcode = '22023';
  end if;
  v_until := (p_signed_on + make_interval(months => coalesce((select s.int_value from public.app_settings s
               where s.key = 'doctor_verification_months'), 12)))::date;
  if v_until < public.ist_today() then
    raise exception 'invalid_field:signed_on' using errcode = '22023';
  end if;
  if (public.doctor_verification_current(p_partner)).id is not null then
    raise exception 'already_verified' using errcode = 'P0001';
  end if;
  insert into public.doctor_verifications (partner_id, agreement_version, agreement_signed_on, valid_until, checks, verified_by, agreement_file_id)
  values (p_partner, v_version, p_signed_on, v_until, '["registration_certificate", "qualification_certificate", "identity"]'::jsonb, v_uid,
          v_d.agreement_file_id)
  returning id into v_id;
  perform public.write_audit(v_uid, 'doctor_profile.verified', 'partner', p_partner, '{}'::jsonb);
  return v_id;
end;
$function$;
CREATE OR REPLACE FUNCTION public.doctor_change_current(p_application uuid, p_kind text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case p_kind
    when 'name' then jsonb_build_object('full_name', coalesce(nullif(btrim(a.type_details ->> 'full_name'), ''), a.business_name))
    when 'registration' then jsonb_build_object('registration_number', a.type_details ->> 'medical_registration_number',
                                                'state_council', a.type_details ->> 'state_medical_council')
      || coalesce((select jsonb_build_object('registration_year', d.registration_year::text) from public.partners p  -- DP1: only when set
                   join public.doctor_profiles d on d.partner_id = p.id
                   where p.application_id = a.id and d.registration_year is not null), '{}'::jsonb)
    when 'qualifications' then jsonb_build_object('qualifications', a.type_details ->> 'qualifications',
                                                  'speciality', a.type_details ->> 'speciality')
    when 'consult_mode' then jsonb_build_object('consult_mode', a.type_details ->> 'consult_mode')
    when 'education' then jsonb_build_object('entries', public.doctor_education_json((select p.id from public.partners p where p.application_id = a.id)))
    when 'photo' then jsonb_build_object('photo_file_id', (select d.photo_file_id from public.partners p
      join public.doctor_profiles d on d.partner_id = p.id where p.application_id = a.id)) end
  from public.partner_applications a where a.id = p_application;
$function$;
CREATE OR REPLACE FUNCTION public.doctor_change_details(p_kind text, p_proposed jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case p_kind
    when 'name' then jsonb_build_object('full_name', p_proposed ->> 'full_name')
    when 'registration' then jsonb_build_object('medical_registration_number', p_proposed ->> 'registration_number',
                                                'state_medical_council', p_proposed ->> 'state_council')
    when 'qualifications' then jsonb_build_object('qualifications', p_proposed ->> 'qualifications',
                                                  'speciality', p_proposed ->> 'speciality')
    when 'consult_mode' then jsonb_build_object('consult_mode', p_proposed ->> 'consult_mode')
    else '{}'::jsonb end;
$function$;
CREATE OR REPLACE FUNCTION public.doctor_change_normalise(p_kind text, p_proposed jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_keys text[] := case p_kind when 'name' then array['full_name']
                               when 'registration' then array['registration_number', 'state_council']
                               when 'qualifications' then array['qualifications', 'speciality']
                               when 'consult_mode' then array['consult_mode'] end;
  v_key text;
  v_val text;
  v_lo integer;
  v_hi integer;
  v_out jsonb := '{}'::jsonb;
begin
  -- DP1: education is a list, a photo carries no values, and a registration may carry its year.
  if p_kind = 'education' then
    if p_proposed is null or jsonb_typeof(p_proposed) <> 'object' or (select array_agg(k) from jsonb_object_keys(p_proposed) k) <> array['entries'] then
      raise exception 'invalid_field:education' using errcode = '22023';
    end if;
    v_out := jsonb_build_object('entries', public.doctor_entries_clean('education', p_proposed -> 'entries'));
    if jsonb_array_length(v_out -> 'entries') = 0 then
      raise exception 'invalid_field:education' using errcode = '22023';
    end if;
    return v_out;
  elsif p_kind = 'photo' then
    if p_proposed is distinct from '{}'::jsonb then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
    return p_proposed;
  elsif p_kind = 'registration' and p_proposed ? 'registration_year' then
    v_val := p_proposed ->> 'registration_year';
    if jsonb_typeof(p_proposed -> 'registration_year') <> 'string' or v_val !~ '^[0-9]{4}$'
       or v_val::integer not between 1940 and extract(year from public.ist_today())::integer then
      raise exception 'invalid_field:registration_year' using errcode = '22023';
    end if;
    v_out := jsonb_build_object('registration_year', v_val);
    p_proposed := p_proposed - 'registration_year';
  end if;
  if v_keys is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_proposed is null or jsonb_typeof(p_proposed) <> 'object' then
    raise exception 'invalid_field:%', v_keys[1] using errcode = '22023';
  end if;
  for v_key in select k from jsonb_object_keys(p_proposed) k loop
    if not (v_key = any (v_keys)) then
      raise exception 'invalid_field:%', v_key using errcode = '22023';
    end if;
  end loop;
  foreach v_key in array v_keys loop
    if jsonb_typeof(p_proposed -> v_key) is distinct from 'string' then
      raise exception 'invalid_field:%', v_key using errcode = '22023';
    end if;
    v_val := btrim(p_proposed ->> v_key);
    if v_key = 'consult_mode' then
      if v_val not in ('online', 'at_clinic', 'both') then
        raise exception 'invalid_field:consult_mode' using errcode = '22023';
      end if;
    else
      v_lo := case v_key when 'registration_number' then 3 else 2 end;
      v_hi := case v_key when 'full_name' then 80 when 'registration_number' then 60 when 'state_council' then 120
                         when 'qualifications' then 200 when 'speciality' then 60 end;
      if char_length(v_val) not between v_lo and v_hi then
        raise exception 'invalid_field:%', v_key using errcode = '22023';
      end if;
    end if;
    v_out := v_out || jsonb_build_object(v_key, v_val);
  end loop;
  return v_out;
end;
$function$;
CREATE OR REPLACE FUNCTION public.save_doctor_profile(p_workspace uuid, p_fields jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_keys text[];
  v_langs text[];
  v_bio text;
  v_exp integer;
  v_conds text[];  -- DP1
  v_jobs jsonb;  -- DP1
begin
  v_p := public.doctor_owner_record(p_workspace);
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select array_agg(k order by k) into v_keys from jsonb_object_keys(p_fields) k;
  if v_keys is null or not (v_keys <@ array['biography', 'languages', 'years_experience', 'conditions', 'experience']) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v_p.id);
  v_p := public.doctor_owner_record(p_workspace);  -- again under the lock
  if (select count(*) from public.audit_log l where l.subject_id = v_p.id and l.actor_id = v_uid
      and l.action like 'doctor\_profile.%' and l.created_at > now() - interval '1 hour')
     >= coalesce((select s.int_value from public.app_settings s where s.key = 'doctor_writes_per_hour'), 60) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if p_fields ? 'biography' then
    if jsonb_typeof(p_fields -> 'biography') not in ('string', 'null') then raise exception 'invalid_input' using errcode = 'P0001'; end if;
    v_bio := nullif(btrim(coalesce(p_fields ->> 'biography', '')), '');
    if v_bio is not null and (char_length(v_bio) > 1500 or lower(v_bio) ~ '(verified|a-curexpress)') then
      raise exception 'invalid_field:biography' using errcode = '22023';
    end if;
  end if;
  if p_fields ? 'languages' then
    if jsonb_typeof(p_fields -> 'languages') not in ('array', 'null') then raise exception 'invalid_input' using errcode = 'P0001'; end if;
    if jsonb_typeof(p_fields -> 'languages') = 'array' then
      select array_agg(distinct btrim(x)) into v_langs from jsonb_array_elements_text(p_fields -> 'languages') x where btrim(x) <> '';
      if v_langs is not null and (cardinality(v_langs) > 10
         or exists (select 1 from unnest(v_langs) x where char_length(x) not between 2 and 40)) then
        raise exception 'invalid_field:languages' using errcode = '22023';
      end if;
    end if;
  end if;
  if p_fields ? 'years_experience' then
    if jsonb_typeof(p_fields -> 'years_experience') not in ('number', 'null') then raise exception 'invalid_input' using errcode = 'P0001'; end if;
    if jsonb_typeof(p_fields -> 'years_experience') = 'number' then
      if (p_fields ->> 'years_experience')::numeric not between 0 and 70 or (p_fields ->> 'years_experience')::numeric % 1 <> 0 then
        raise exception 'invalid_field:years_experience' using errcode = '22023';
      end if;
      v_exp := (p_fields ->> 'years_experience')::integer;
    end if;
  end if;
  -- DP1: conditions from the managed list and experience entries. Present keys replace the whole list; null clears it.
  if p_fields ? 'conditions' then
    if jsonb_typeof(p_fields -> 'conditions') not in ('array', 'null') then raise exception 'invalid_input' using errcode = 'P0001'; end if;
    if jsonb_typeof(p_fields -> 'conditions') = 'array' then
      select array_agg(x order by n) into v_conds from jsonb_array_elements_text(p_fields -> 'conditions') with ordinality e(x, n);
      if cardinality(v_conds) > 12 or (select count(distinct x) from unnest(v_conds) x) <> cardinality(v_conds)
         or exists (select 1 from unnest(v_conds) x where not exists (
              select 1 from public.conditions c where c.slug = x
                and (c.active or exists (select 1 from public.doctor_conditions dc where dc.partner_id = v_p.id and dc.condition_slug = x)))) then
        raise exception 'invalid_field:conditions' using errcode = '22023';
      end if;
    end if;
  end if;
  if p_fields ? 'experience' then
    if jsonb_typeof(p_fields -> 'experience') not in ('array', 'null') then raise exception 'invalid_input' using errcode = 'P0001'; end if;
    v_jobs := case when jsonb_typeof(p_fields -> 'experience') = 'array'
                   then public.doctor_entries_clean('experience', p_fields -> 'experience') else '[]'::jsonb end;
  end if;
  if p_fields ? 'conditions' then
    delete from public.doctor_conditions where partner_id = v_p.id;
    insert into public.doctor_conditions (partner_id, condition_slug, position)
    select v_p.id, x, n from unnest(v_conds) with ordinality e(x, n);
  end if;
  if p_fields ? 'experience' then
    delete from public.doctor_experience where partner_id = v_p.id;
    insert into public.doctor_experience (partner_id, position, role, place, start_year, end_year)
    select v_p.id, n, x ->> 'role', x ->> 'place', (x ->> 'start_year')::smallint, (x ->> 'end_year')::smallint
    from jsonb_array_elements(v_jobs) with ordinality e(x, n);
  end if;
  update public.doctor_profiles set
    biography = case when p_fields ? 'biography' then v_bio else biography end,
    languages = case when p_fields ? 'languages' then v_langs else languages end,
    years_experience = case when p_fields ? 'years_experience' then v_exp else years_experience end,
    updated_at = now(), updated_by = v_uid
  where partner_id = v_p.id;
  perform public.write_audit(v_uid, 'doctor_profile.saved', 'partner', v_p.id, jsonb_build_object('fields', to_jsonb(v_keys)));
end;
$function$;
comment on function public.save_doctor_profile(uuid, jsonb) is 'C3a, DP1: the doctor saves biography, languages, years of experience, conditions (up to 12 from the list) and experience entries (up to 10); present keys only, null clears. Text never mentions verification (Addendum B).';
