import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getFlags } from "@acurexpress/core";
import { getFreeSlots } from "@acurexpress/db/directory";
import { createClient } from "@acurexpress/db/server";
import { BookingForm } from "@/features/appointments/booking-form";
import { loadAppointments } from "@/features/appointments/data";
import { requirePatient } from "@/features/auth/server/require-patient";
import { cachedEntry, directoryGate } from "@/features/directory/server";
import { loadProfileContext } from "@/features/profiles/server/selected-profile";
import type { Locale } from "@/i18n/routing";
import { PrivatePage } from "../../../page-header";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/book/[clinic]/[doctor]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "booking" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

/** Fully per-request, like the rest of (patient). */
export const instant = false;

const todayIst = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

/**
 * C7a (docs/specs/clinic-c7a-at-clinic-booking.md §4): book a visit with a doctor at a clinic. Hidden (404)
 * unless the clinicBooking flag is on; the database decides whether the doctor can take bookings.
 */
async function BookingContent({
  params,
  searchParams,
}: {
  params: PageProps<"/[locale]/book/[clinic]/[doctor]">["params"];
  searchParams: PageProps<"/[locale]/book/[clinic]/[doctor]">["searchParams"];
}) {
  const { clinic, doctor } = await params;
  const changeId = (await searchParams).change;
  await connection(); // per request: today's date and the user's session
  if (!getFlags().clinicBooking) notFound();
  if (!/^CLN-[A-Z2-9]{6}$/.test(clinic) || !/^DOC-[A-Z2-9]{6}$/.test(doctor)) notFound();
  const auth = await requirePatient(`/book/${clinic}/${doctor}`);
  const t = await getTranslations("booking");
  if ((await directoryGate()) !== "ok") return <p role="alert">{t("unavailable")}</p>;
  const supabase = await createClient();
  const [clinicEntry, doctorEntry, slots, context] = await Promise.all([
    cachedEntry(clinic),
    cachedEntry(doctor),
    getFreeSlots(clinic, doctor, todayIst(), 7),
    loadProfileContext(supabase, auth.user.id),
  ]);
  if (clinicEntry === "missing" || doctorEntry === "missing") notFound();
  if (!clinicEntry || !doctorEntry || !slots) return <p role="alert">{t("unavailable")}</p>;
  // C7b-1: change mode moves one of the account's own visits with this doctor at this clinic.
  let change: { id: string; patientName: string } | undefined;
  if (typeof changeId === "string") {
    const upcoming = await loadAppointments(supabase, "upcoming");
    const found = upcoming?.find(
      (a) =>
        a.id === changeId &&
        a.canReschedule &&
        a.clinic.reference === clinic &&
        a.doctor.reference === doctor,
    );
    if (!found) notFound();
    change = { id: found.id, patientName: found.patientName };
  }
  // BP0a B10.3: a plain reason; the switch being closed reads differently from this doctor not taking bookings.
  if (!slots.bookable || slots.fee_paise === undefined)
    return (
      <p className="panel border border-line p-6 text-body">
        {slots.reason === "closed" ? t("errors.booking_closed") : t("notBookable")}
      </p>
    );
  return (
    <BookingForm
      key={change?.id ?? "new"}
      clinic={{ reference: clinic, name: clinicEntry.name }}
      doctor={{ reference: doctor, name: doctorEntry.name }}
      feePaise={slots.fee_paise}
      cancelNoticeMinutes={slots.cancel_notice_minutes ?? 120}
      slots={slots.slots.map((s) => ({ startsAt: s.starts_at, endsAt: s.ends_at }))}
      profiles={context.active.map((p) => ({ id: p.id, name: p.fullName, isSelf: p.isSelf }))}
      change={change}
    />
  );
}

export default async function BookingPage({
  params,
  searchParams,
}: PageProps<"/[locale]/book/[clinic]/[doctor]">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("booking");
  return (
    <PrivatePage title={t("title")} intro={t("intro")}>
      <Suspense fallback={<div className="panel min-h-48 border border-line" aria-busy="true" />}>
        <BookingContent params={params} searchParams={searchParams} />
      </Suspense>
    </PrivatePage>
  );
}
