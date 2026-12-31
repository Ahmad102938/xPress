import type { Metadata } from "next";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getFlags, keptDiscount, uuidSchema } from "@acurexpress/core";
import { getFreeSlots } from "@acurexpress/db/directory";
import { createClient } from "@acurexpress/db/server";
import { Button } from "@acurexpress/ui";
import { BookingForm } from "@/features/appointments/booking-form";
import { Confirmation } from "@/features/appointments/booking/confirmation";
import { bookedView } from "@/features/appointments/booking/confirmed";
import { BookingNotice, CallClinic, OtherDoctors } from "@/features/appointments/booking/notice";
import { SignInCard } from "@/features/appointments/booking/sign-in-card";
import {
  BOOKING_DAYS,
  chosenInstant,
  parseChosen,
  withOwnHold,
} from "@/features/appointments/booking/slots";
import { loadAppointmentDetail, loadAppointments } from "@/features/appointments/data";
import { loadOwnHold } from "@/features/appointments/own-hold";
import { authState } from "@/features/auth/server/auth-state";
import { loginHref, requirePatient } from "@/features/auth/server/require-patient";
import { bookingOpen } from "@/features/booking/open";
import { addressText } from "@/features/directory/links";
import { cachedEntry, directoryGate } from "@/features/directory/server";
import { loadVisitOffers } from "@/features/offers/price";
import { loadProfileContext } from "@/features/profiles/server/selected-profile";
import { Link, redirect } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";

type Props = PageProps<"/[locale]/book/[clinic]/[doctor]">;

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { locale } = await params;
  const booked = (await searchParams).booked !== undefined;
  const t = await getTranslations({ locale: locale as Locale, namespace: "booking" });
  return {
    title: booked ? t("confirmationTitle") : t("title"),
    robots: { index: false, follow: false },
  };
}

/** Fully per-request, like the rest of (patient). */
export const instant = false;

const todayIst = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

/**
 * C7a (docs/specs/clinic-c7a-at-clinic-booking.md §4), UI-P1 §7: book a visit with a doctor at a clinic. Hidden (404)
 * unless the clinicBooking flag is on; the database decides whether the doctor can take bookings. Order of checks:
 * flag, reference format, sign-in, visitor limit, database.
 */
async function BookingContent({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const { clinic, doctor, locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  const query = await searchParams;
  const changeId = query.change;
  await connection(); // per request: today's date and the user's session
  if (!getFlags().clinicBooking) notFound();
  if (!/^CLN-[A-Z2-9]{6}$/.test(clinic) || !/^DOC-[A-Z2-9]{6}$/.test(doctor)) notFound();
  const chosen = parseChosen(query);
  // The chosen day and time come back after sign-in. A visit's id never travels in ?next=, so someone moving a visit
  // or reading its confirmation returns to My appointments, not to a new booking.
  const aboutVisit = changeId !== undefined || query.booked !== undefined;
  const kept = new URLSearchParams(
    Object.entries(chosen).flatMap(([k, v]) => (v ? [[k, v] as [string, string]] : [])),
  ).toString();
  const back = aboutVisit ? "/appointments" : `/book/${clinic}/${doctor}${kept ? `?${kept}` : ""}`;
  const auth = await authState();
  const signedOut = auth.state === "signed_out" && !aboutVisit;
  const user = signedOut
    ? null
    : auth.state === "signed_in" && auth.user
      ? auth.user
      : (await requirePatient(back)).user;
  const t = await getTranslations({ locale, namespace: "booking" });
  if (user && query.booked !== undefined)
    return <Booked id={query.booked} clinic={clinic} doctor={doctor} locale={locale} />;
  const gate = await directoryGate();
  if (gate !== "ok")
    return (
      <BookingNotice page alert>
        {gate === "limited"
          ? (await getTranslations({ locale, namespace: "directory" }))("tooMany")
          : t("unavailable")}
      </BookingNotice>
    );

  if (!user) {
    const [clinicEntry, doctorEntry, open] = await Promise.all([
      cachedEntry(clinic),
      cachedEntry(doctor),
      bookingOpen(),
    ]);
    if (clinicEntry === "missing" || doctorEntry === "missing") notFound();
    if (!clinicEntry || !doctorEntry || clinicEntry.type !== "clinic")
      return (
        <BookingNotice page alert>
          {t("unavailable")}
        </BookingNotice>
      );
    if (!open)
      return (
        <BookingNotice page actions={<CallClinic phone={clinicEntry.phone} />}>
          {t("errors.booking_closed")}
        </BookingNotice>
      );
    return (
      <SignInCard
        doctor={doctorEntry.name}
        clinic={clinicEntry.name}
        startsAt={chosenInstant(chosen)}
        login={loginHref(locale === routing.defaultLocale ? back : `/${locale}${back}`)}
      />
    );
  }

  const supabase = await createClient();
  const today = todayIst();
  const [clinicEntry, doctorEntry, slots, context, hold, offers] = await Promise.all([
    cachedEntry(clinic),
    cachedEntry(doctor),
    getFreeSlots(clinic, doctor, today, BOOKING_DAYS),
    loadProfileContext(supabase, user.id),
    loadOwnHold(supabase),
    // OF1: a moved visit keeps the price it has, so only a new one is offered anything.
    getFlags().offers && changeId === undefined ? loadVisitOffers(supabase, clinic, doctor) : null,
  ]);
  if (clinicEntry === "missing" || doctorEntry === "missing") notFound();
  if (!clinicEntry || !doctorEntry || !slots)
    return (
      <BookingNotice page alert actions={<OtherDoctors clinic={clinic} />}>
        {t("unavailable")}
      </BookingNotice>
    );
  if (clinicEntry.type !== "clinic" || doctorEntry.type !== "doctor") notFound();
  // C7b-1: change mode moves one of the account's own visits with this doctor at this clinic.
  let change: React.ComponentProps<typeof BookingForm>["change"];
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
    change = {
      id: found.id,
      patientName: found.patientName,
      ...(found.discountPaise > 0 &&
        slots.fee_paise !== undefined && {
          offer: {
            titleEn: found.offer?.titleEn ?? "",
            titleHi: found.offer?.titleHi ?? "",
            discountPaise: keptDiscount(found.discountPaise, slots.fee_paise),
          },
        }),
    };
  }
  // BP0a B10.3: a plain reason; the switch being closed reads differently from this doctor not taking bookings.
  if (!slots.bookable || slots.fee_paise === undefined)
    return slots.reason === "closed" ? (
      <BookingNotice page actions={<CallClinic phone={clinicEntry.phone} />}>
        {t("errors.booking_closed")}
      </BookingNotice>
    ) : (
      <BookingNotice
        page
        actions={
          <>
            <CallClinic phone={clinicEntry.phone} />
            <OtherDoctors clinic={clinic} />
          </>
        }
      >
        {t("notBookable")}
      </BookingNotice>
    );
  return (
    <BookingForm
      key={change?.id ?? "new"}
      clinic={{
        reference: clinic,
        name: clinicEntry.name,
        address: addressText(clinicEntry.address),
        phone: clinicEntry.phone,
      }}
      doctor={{
        reference: doctor,
        name: doctorEntry.name,
        verified: doctorEntry.verification !== undefined,
        line:
          [doctorEntry.speciality, doctorEntry.qualifications].filter(Boolean).join(", ") || null,
      }}
      feePaise={slots.fee_paise}
      cancelNoticeMinutes={slots.cancel_notice_minutes ?? 120}
      slots={withOwnHold(
        slots.slots.map((s) => ({ startsAt: s.starts_at })),
        hold,
        clinic,
        doctor,
      )}
      states={slots.days}
      today={today}
      chosen={chosen}
      profiles={context.active.map((p) => ({ id: p.id, name: p.fullName, isSelf: p.isSelf }))}
      change={change}
      offers={offers}
    />
  );
}

/** UI-P1 D5: the confirmation of one visit, read with the person's own session (booking/confirmed.ts decides). */
async function Booked({
  id,
  clinic,
  doctor,
  locale,
}: {
  id: string | string[];
  clinic: string;
  doctor: string;
  locale: Locale;
}) {
  const parsed = uuidSchema.safeParse(id);
  const visit = parsed.success
    ? await loadAppointmentDetail(await createClient(), parsed.data)
    : "not_found";
  const view = bookedView(visit, { clinic, doctor });
  if (view === "appointment" && parsed.success)
    return redirect({ href: `/appointments/${parsed.data}`, locale });
  if (view !== "confirmation" || visit === null || visit === "not_found") {
    const t = await getTranslations({ locale, namespace: "booking" });
    const tVisits = await getTranslations({ locale, namespace: "appointments" });
    // The same words for a visit that does not exist and for someone else's.
    return (
      <BookingNotice
        page
        alert
        actions={
          <Button asChild variant="outline">
            <Link href="/appointments">{t("seeAppointments")}</Link>
          </Button>
        }
      >
        {view === "missing" ? (
          <>
            <h1>{tVisits("notFoundTitle")}</h1>
            <p className="mt-1 text-base font-normal text-body">{tVisits("notFoundBody")}</p>
          </>
        ) : (
          <h1>{t("bookedUnread")}</h1>
        )}
      </BookingNotice>
    );
  }
  // Extras from the public listing; without them (visitor limit, clinic no longer listed) the visit still shows.
  const entry = (await directoryGate()) === "ok" ? await cachedEntry(clinic) : null;
  const listed = entry && entry !== "missing" && entry.type === "clinic" ? entry : null;
  return (
    <Confirmation
      visit={visit}
      phone={listed?.phone}
      instructions={listed?.appointment_instructions}
    />
  );
}

/** The way back, the title and the intro of the booking steps; the confirmation has its own title. */
async function Heading({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const { clinic, locale } = await params;
  const { change, booked } = await searchParams;
  if (booked !== undefined) return null;
  const moving = change !== undefined;
  const t = await getTranslations({ locale: locale as Locale, namespace: "booking" });
  return (
    <>
      <Link
        href={moving ? "/appointments" : `/clinics/${encodeURIComponent(clinic)}`}
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {moving ? t("backToAppointments") : t("backToClinic")}
      </Link>
      <h1 className="text-xl leading-7 font-bold text-balance text-ink md:mt-1 md:text-[32px] md:leading-10">
        {t("title")}
      </h1>
      <p className="mt-0.5 mb-3 max-w-prose text-sm text-body md:mt-1 md:mb-6 md:text-base">
        {t("intro")}
      </p>
    </>
  );
}

export default async function BookingPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <div className="min-h-[60vh] bg-[var(--page-bg-partner)]">
      <div className="mx-auto max-w-[1232px] px-4 pt-1 pb-4 md:py-6">
        <Suspense fallback={<div className="h-28 md:h-36" />}>
          <Heading params={params} searchParams={searchParams} />
        </Suspense>
        <Suspense
          fallback={
            <div
              aria-busy="true"
              className="grid gap-4 md:gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
            >
              <div className="h-96 animate-pulse rounded-card bg-panel motion-reduce:animate-none" />
              <div className="hidden h-72 animate-pulse rounded-card bg-panel motion-reduce:animate-none lg:block" />
            </div>
          }
        >
          <BookingContent params={params} searchParams={searchParams} />
        </Suspense>
      </div>
    </div>
  );
}
