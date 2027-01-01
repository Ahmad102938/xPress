import { localSql } from "./local-db";

/**
 * BP0a: a listed clinic and doctor with an active link, timings 09:00-12:00, a Rs 500 fee and HCQ's booking switch
 * on, plus two patients and a staff member (synthetic @example.test users; purgeTestUsers removes them). LOCAL only:
 * every call goes through the localSql guards. Shared by booking-concurrency and booking-open.
 */
/** Tomorrow at an IST time, as a fixed timestamptz literal (computed as postgres; API roles cannot call ist_today). */
export const TOMORROW = (time: string) =>
  `'${localSql(`select (((public.ist_today() + 1)::timestamp + time '${time}') at time zone 'Asia/Kolkata')::text`).trim()}'::timestamptz`;
export const mail = (tag: string, who: string) => `bp0a.${tag}.${who}@example.test`;
/** The claims of a user (set as postgres, then the role drops to authenticated for the rest of the transaction). */
export function asUser(email: string, aal = "aal1"): string {
  return `select set_config('request.jwt.claims', (select json_build_object('sub', u.id, 'role', 'authenticated',
      'aal', '${aal}', 'session_id', (select s.id from auth.sessions s where s.user_id = u.id limit 1))::text
    from auth.users u where u.email = '${email}'), true);
  set local role authenticated;`;
}

export type Ids = {
  clinicApp: string;
  clinic: string;
  doctor: string;
  link: string;
  clinicRef: string;
  doctorRef: string;
};

/** A listed clinic and doctor with an active link, timings 09:00-12:00, a Rs 500 fee and booking on; two patients. */
export function seed(tag: string): Ids {
  const users = ["oc", "od", "p1", "p2", "staff"].map((w) => `'${mail(tag, w)}'`).join(",");
  localSql(`
    begin;
    insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
    select gen_random_uuid(), 'authenticated', 'authenticated', e, now(), '{}', now(), now() from unnest(array[${users}]) e;
    insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
    select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now() from auth.users where email in (${users});
    insert into auth.sessions (id, user_id, created_at, updated_at)
    select gen_random_uuid(), id, now(), now() from auth.users where email in (${users});
    insert into public.staff_members (user_id, login_email, display_name, status)
    select id, email, 'BP0a staff', 'active' from auth.users where email = '${mail(tag, "staff")}';
    insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from auth.users where email = '${mail(tag, "staff")}';
    insert into public.staff_sessions (session_id, user_id, chain_started_at)
    select s.id, s.user_id, now() from auth.sessions s join auth.users u on u.id = s.user_id where u.email = '${mail(tag, "staff")}';
    insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round, business_name,
      business_mobile, address_line1, address_line2, city, state_code, pincode, type_details)
    select u.id, x.t::public.partner_type, 'submitted', now(), 1, x.n, '+919811100009', '7 Test Road', 'Test Area', 'Bhopal', 'MP',
      '462001', x.d::jsonb
    from (values
      ('${mail(tag, "oc")}', 'clinic', 'BP0a ${tag} Clinic',
       '{"clinic_registration_number":"BP0A-${tag}-C","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
      ('${mail(tag, "od")}', 'independent_doctor', 'BP0a ${tag} Doctor',
       '{"full_name":"Dr Race ${tag}","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"BP0A-${tag}-D","state_medical_council":"MP","consult_mode":"at_clinic"}')
    ) x(m, t, n, d) join auth.users u on u.email = x.m;
    insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size,
      size_bytes, review_state, pending_expires_at, uploaded_at)
    select a.id, a.owner_user_id, case a.partner_type when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
      a.owner_user_id::text || '/bp0a.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
    from public.partner_applications a join auth.users u on u.id = a.owner_user_id where u.email in ('${mail(tag, "oc")}', '${mail(tag, "od")}');
    update public.partner_documents set verified_at = now()
    where owner_user_id in (select id from auth.users where email in ('${mail(tag, "oc")}', '${mail(tag, "od")}'));
    insert into public.consents (user_id, consent_type, document_version, granted, source)
    select id, 'partner_listing', 'draft-2026-11', true, 'email' from auth.users where email in ('${mail(tag, "oc")}', '${mail(tag, "od")}');
    update public.partner_applications set status = 'approved', reviewed_at = now()
    where owner_user_id in (select id from auth.users where email in ('${mail(tag, "oc")}', '${mail(tag, "od")}'));
    commit;`);
  const ids = localSql(`
    select c.application_id, c.id, d.id, c.reference, d.reference
    from public.partners c join public.partner_applications ca on ca.id = c.application_id join auth.users cu on cu.id = ca.owner_user_id,
         public.partners d join public.partner_applications da on da.id = d.application_id join auth.users du on du.id = da.owner_user_id
    where cu.email = '${mail(tag, "oc")}' and du.email = '${mail(tag, "od")}'`)
    .trim()
    .split("|");
  const [clinicApp, clinic, doctor, clinicRef, doctorRef] = ids as [
    string,
    string,
    string,
    string,
    string,
  ];
  const week = (span: string) => {
    const day = JSON.stringify([span.split("-")]);
    return `'${JSON.stringify(Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [String(d), JSON.parse(day)])))}'::jsonb`;
  };
  localSql(`
    begin;
    update public.partners set profile_state = 'approved' where id = '${clinic}';
    insert into public.shop_hours_versions (partner_id, week) values ('${clinic}', ${week("00:00-24:00")});
    insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
    select '${clinic}', '${doctor}', 'pending_hcq', 'clinic', c.id, d.id, now()
    from auth.users c, auth.users d where c.email = '${mail(tag, "oc")}' and d.email = '${mail(tag, "od")}';
    update public.clinic_doctor_links set state = 'active', decided_at = now() where doctor_id = '${doctor}';
    insert into public.doctor_schedule_versions (doctor_id, link_id, week, slot_minutes, effective_from, state, proposed_side, proposed_by)
    select '${doctor}', (select id from public.clinic_doctor_links where doctor_id = '${doctor}'), ${week("09:00-12:00")}, 30,
      public.ist_today(), 'active', 'clinic', (select id from auth.users where email = '${mail(tag, "oc")}');
    insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
    select '${doctor}', id, 50000, (select id from auth.users where email = '${mail(tag, "od")}')
    from public.clinic_doctor_links where doctor_id = '${doctor}';
    update public.doctor_profiles set booking_enabled = true, booking_set_at = now(),
      booking_set_by = (select id from auth.users where email = '${mail(tag, "staff")}') where partner_id = '${doctor}';
    commit;`);
  for (const p of ["p1", "p2"]) {
    localSql(
      `begin; ${asUser(mail(tag, p))} select public.finish_signup('Test Patient ${p.toUpperCase()}', false, 'email'); commit;`,
    );
  }
  const link = localSql(
    `select id from public.clinic_doctor_links where doctor_id = '${doctor}'`,
  ).trim();
  return { clinicApp, clinic, doctor, link, clinicRef, doctorRef };
}

/** The patient's own profile id, read as postgres before the role drops. */
export const selfProfile = (email: string) =>
  localSql(`select pa.patient_profile_id from public.profile_access pa join auth.users u on u.id = pa.account_id
    where u.email = '${email}' and pa.relationship = 'self'`).trim();

/**
 * VID1 (docs/specs/consult-video-livekit.md): a confirmed online booking of this patient with the seeded doctor, 30 minutes,
 * starting `minutes` from now. Returns the consultation's id.
 */
export function seedOnline(
  ids: Ids,
  patient: string | { profile: string },
  minutes: number,
): string {
  const who =
    typeof patient === "string" ? `u.email = '${patient}'` : `pp.full_name = '${patient.profile}'`;
  localSql(`insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
    select p.id, null, 40000, a.owner_user_id from public.partners p join public.partner_applications a on a.id = p.application_id
    where p.id = '${ids.doctor}' and not exists (select 1 from public.doctor_fees where doctor_id = p.id and link_id is null)`);
  return localSql(`with a as (
      insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, mode, payment_mode,
        starts_at, ends_at, fee_paise, fee_id)
      select public.appointment_new_reference(), pa.patient_profile_id, u.id, pp.full_name, '${ids.doctor}', 'online', 'prepaid',
        now() + interval '${minutes} minutes', now() + interval '${minutes + 30} minutes', f.amount_paise, f.id
      from auth.users u join public.profile_access pa on pa.account_id = u.id and pa.relationship = 'self'
      join public.patient_profiles pp on pp.id = pa.patient_profile_id
      join public.doctor_fees f on f.doctor_id = '${ids.doctor}' and f.link_id is null
      where ${who} returning id)
    select id from a`)
    .trim()
    .split("\n")
    .slice(0, 1)
    .map((appointment) =>
      localSql(
        `select id from public.consultations where appointment_id = '${appointment}'`,
      ).trim(),
    )[0] as string;
}
