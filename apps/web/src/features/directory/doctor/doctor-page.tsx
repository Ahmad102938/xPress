import { Suspense, type ReactNode } from "react";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  GraduationCap,
  Languages,
  Navigation,
} from "lucide-react";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { getFlags } from "@acurexpress/core";
import type { DoctorReview, SimilarDoctor, SiteOffer } from "@acurexpress/db/directory";
import { Button, cn, RegisteredBadge, VerifiedBadge } from "@acurexpress/ui";
import { ProfileLink } from "@/features/directory/components/profile-link";
import { ClinicLogo } from "@/features/appointments/detail-client";
import { bookingOpen } from "@/features/booking/open";
import { OfferLine } from "@/features/offers/offer-line";
import { SaveDoctorButton } from "@/features/saved-doctors/save-button";
import { Link } from "@/i18n/navigation";
import { cardClass } from "../clinic/chips";
import { HoursTable } from "../clinic/hours-table";
import { SectionNav } from "../clinic/section-nav";
import {
  addDays,
  clinicIntervals,
  clockDate,
  istNow,
  openState,
  TIME_FORMAT,
  weekdayOf,
  type Weekday,
} from "../clinic/time";
import { addressText, directionsUrl } from "../links";
import {
  cachedDoctorReviews,
  cachedVisitTimes,
  cachedPlaces,
  cachedSimilarDoctors,
  cachedSiteOffers,
  directoryGate,
  entryFor,
} from "../server";
import { BookingBar, BookingPanel, ClinicBookButton, VisitProvider } from "./booking-panel";
import { CheckDialog } from "./check-dialog";
import { ClinicTimings } from "./clinic-timings";
import { DistanceAway } from "./distance-away";
import { DoctorPhoto } from "./doctor-photo";
import {
  bookingClinics,
  dayOffset,
  doctorCity,
  faqs,
  sectionIds,
  timeline,
  type BookingClinic,
  type DoctorEntry,
  type DoctorPlaces,
  type Faq,
  type PlaceClinic,
  type VisitTimesRead,
} from "./model";
import { ReadMore } from "./read-more";
import { DoctorReviews } from "./reviews";
import { ShareButton } from "./share-button";

const h2 = "text-base leading-6 font-bold text-ink md:text-[22px] md:leading-8";
const section =
  "scroll-mt-[calc(var(--header-h)+3.5rem)] border-t border-line py-4 md:scroll-mt-28 md:py-7 [nav+&]:border-t-0";

/** The public doctor page (DP2, docs/design/doctor-profile). Reads and rate limit as in L1 and C6. */
export function DoctorDetailsPage({ params }: { params: Promise<{ reference: string }> }) {
  return (
    <div className="bg-panel">
      <div className="mx-auto max-w-7xl px-4 pt-1 pb-4 md:pt-3 md:pb-10">
        <Suspense fallback={<Skeleton />}>
          <Doctor params={params} />
        </Suspense>
      </div>
    </div>
  );
}

const grid =
  "grid grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_18rem] md:gap-6 lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:gap-10";

async function Skeleton() {
  const t = await getTranslations("directory");
  const block = "animate-pulse rounded-card bg-tint-blue motion-reduce:animate-none";
  return (
    <div className="pt-10">
      <p role="status" className="sr-only">
        {t("loading")}
      </p>
      <div aria-hidden="true" className={grid}>
        <div className="grid content-start gap-4">
          <div className={cn(block, "h-52")} />
          <div className={cn(block, "h-11")} />
          <div className={cn(block, "h-40")} />
        </div>
        <div className={cn(block, "hidden h-80 md:block")} />
      </div>
    </div>
  );
}

function Notice({ children, alert }: { children: ReactNode; alert?: boolean }) {
  return (
    <div
      role={alert ? "alert" : undefined}
      className={cn(cardClass, "mx-auto my-6 grid max-w-xl justify-items-start gap-2 p-5 md:p-6")}
    >
      {children}
    </div>
  );
}

async function FindAnother() {
  const t = await getTranslations("directory.doctor");
  return (
    <Button asChild variant="outline" className="mt-1">
      <Link href="/doctors">
        <ArrowLeft aria-hidden="true" />
        {t("findAnother")}
      </Link>
    </Button>
  );
}

/** Try again: a plain link to the same page, so it works before (or without) scripts. */
async function Retry() {
  const t = await getTranslations("directory");
  return (
    <Button asChild>
      <a href="">{t("retry")}</a>
    </Button>
  );
}

/** The address is not a doctor's reference at all. */
export async function DoctorNotFound() {
  const t = await getTranslations("directory.doctor");
  return (
    <div className="bg-panel px-4 py-4">
      <Notice>
        <h1 className="text-xl font-bold text-ink md:text-2xl">{t("notFoundTitle")}</h1>
        <p className="text-body">{t("notFoundBody")}</p>
        <FindAnother />
      </Notice>
    </div>
  );
}

async function Doctor({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  const t = await getTranslations("directory");
  const gate = await directoryGate();
  if (gate === "limited")
    return (
      <Notice alert>
        <p className="text-ink">{t("tooMany")}</p>
        <Retry />
      </Notice>
    );
  // C6: the other reads run with the entry, after the one rate-limit count.
  const [entry, places, similar, reviews, open, offers] =
    gate === "ok"
      ? await Promise.all([
          entryFor("independent_doctor", reference),
          cachedPlaces(reference),
          cachedSimilarDoctors(reference),
          cachedDoctorReviews(reference),
          bookingOpen(), // BP0a B1 / TC-1: read per request, never cached.
          getFlags().offers ? cachedSiteOffers(reference) : [],
        ])
      : [null, null, [], [], false, []];
  if (entry === null)
    return (
      <Notice alert>
        <h1 className="text-xl font-bold text-ink md:text-2xl">{t("doctor.failedTitle")}</h1>
        <p className="text-body">{t("doctor.failedBody")}</p>
        <Retry />
      </Notice>
    );
  // Not listed (paused, suspended or never was): one answer for all, so the page gives nothing away.
  if (entry === "missing" || entry.type !== "doctor")
    return (
      <Notice>
        <h1 className="text-xl font-bold text-ink md:text-2xl">{t("doctor.unavailableTitle")}</h1>
        <p className="text-body">{t("doctor.unavailableBody")}</p>
        <FindAnother />
      </Notice>
    );
  const now = new Date();
  const roster = places?.type === "doctor" ? places : null;
  const today = istNow(now).date;
  const times = open
    ? Object.fromEntries(
        await Promise.all(
          (roster?.clinics ?? [])
            .filter((c) => c.bookable === true)
            .map(
              async (c) =>
                [c.reference, await cachedVisitTimes(c.reference, entry.reference, today)] as const,
            ),
        ),
      )
    : {};
  return (
    <DoctorView
      entry={entry}
      places={roster}
      similar={similar}
      reviews={reviews}
      open={open}
      times={times}
      now={now}
      offers={offers}
    />
  );
}

/** The page for one loaded doctor. Renders only: the database and model.ts decided everything it shows. */
export async function DoctorView({
  entry,
  places,
  similar,
  reviews,
  open,
  times,
  now,
  offers = [],
}: {
  entry: DoctorEntry;
  /** null: the clinics could not be read. */
  places: DoctorPlaces | null;
  similar: SimilarDoctor[];
  /** Approved ones only; none: no section and no tab. */
  reviews: DoctorReview[];
  open: boolean;
  times: Record<string, VisitTimesRead>;
  now: Date;
  /** OF1: offers shown on the site that apply to this doctor. */
  offers?: SiteOffer[];
}) {
  const t = await getTranslations("directory.doctor");
  const clinics = places?.clinics ?? [];
  const booking = bookingClinics(clinics, { open, now, times, offers });
  const items = timeline(entry);
  const questions = faqs(entry, clinics);
  const conditions = entry.conditions ?? [];
  const city = doctorCity(entry);
  const registration = entry.registration;
  const has = {
    about: !!entry.biography || conditions.length > 0,
    clinics: places === null || clinics.length > 0,
    reviews: reviews.length > 0,
    education: items.length > 0,
    faqs: questions.length > 0,
  };
  const labels = {
    about: t("tabs.about"),
    clinics: t("tabs.clinics", { count: Math.max(clinics.length, 1) }),
    reviews: t("tabs.reviews"),
    education: t("tabs.education"),
    faqs: t("tabs.faqs"),
  };
  const online = entry.consult_mode === "online" || entry.consult_mode === "both";
  const iso = now.toISOString();

  return (
    <VisitProvider doctor={entry.reference} clinics={booking} online={online} now={iso}>
      <article aria-labelledby="entry-name">
        <Breadcrumb entry={entry} city={city} />
        <div className={grid}>
          <div className="min-w-0">
            <Identity entry={entry} />
            <SectionNav
              plain
              label={t("tabs.label")}
              sections={sectionIds(has).map((id) => ({ id, label: labels[id] }))}
            />
            {has.about && (
              <section id="about" aria-labelledby="about-title" className={section}>
                <h2 id="about-title" className={h2}>
                  {t("aboutTitle", { name: entry.name })}
                </h2>
                {entry.biography && <ReadMore text={entry.biography} />}
                {conditions.length > 0 && <Treats conditions={conditions} />}
              </section>
            )}
            {has.clinics && (
              <section id="clinics" aria-labelledby="clinics-title" className={section}>
                <h2 id="clinics-title" className={h2}>
                  {labels.clinics}
                </h2>
                {places === null ? (
                  <div role="status" className="mt-2 grid justify-items-start gap-2">
                    <p className="text-sm text-ink md:text-base">{t("clinicsFailed")}</p>
                    <Retry />
                  </div>
                ) : (
                  <ul className="mt-1 divide-y divide-line md:mt-2">
                    {clinics.map((c, i) => (
                      <ClinicRow key={c.reference} clinic={c} booking={booking[i]} now={now} />
                    ))}
                  </ul>
                )}
              </section>
            )}
            {has.reviews && (
              <section id="reviews" aria-labelledby="reviews-title" className={section}>
                <h2 id="reviews-title" className={h2}>
                  {t("reviewsTitle")}
                </h2>
                <DoctorReviews reviews={reviews} />
              </section>
            )}
            {items.length > 0 && (
              <section id="education" aria-labelledby="education-title" className={section}>
                <h2 id="education-title" className={h2}>
                  {t("educationTitle")}
                </h2>
                {items.some((i) => i.kind === "work") && (
                  <p className="mt-0.5 text-[13px] leading-5 text-body md:text-sm">
                    {t("workNote", { name: entry.name })}
                  </p>
                )}
                <ol className="mt-3 md:mt-4">
                  {items.map((item, i) => (
                    <li
                      key={`${item.kind}-${item.title}-${item.place}-${item.from}-${item.to}`}
                      className="relative pb-4 pl-6 last:pb-0 md:pb-5 md:pl-8"
                    >
                      {i < items.length - 1 && (
                        <span
                          aria-hidden="true"
                          className="absolute top-3 bottom-0 left-[4.5px] w-px bg-line"
                        />
                      )}
                      <span
                        aria-hidden="true"
                        className={cn(
                          "absolute top-1.5 left-0 size-2.5 rounded-full",
                          i === 0 ? "bg-brand-blue" : i === 1 ? "bg-sky" : "bg-line-strong",
                        )}
                      />
                      <p className="text-sm leading-5 font-semibold break-words text-ink md:text-base md:leading-6">
                        {t("titleAt", { title: item.title, place: item.place })}
                      </p>
                      <p className="text-[13px] leading-5 text-body tabular-nums md:text-sm">
                        {item.to === null
                          ? t("yearsPresent", { from: String(item.from) })
                          : item.from === null || item.from === item.to
                            ? String(item.to)
                            : t("years", { from: String(item.from), to: String(item.to) })}
                      </p>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {registration && (registration.number || registration.council || registration.year) && (
              <section id="registration" aria-labelledby="registration-title" className={section}>
                <h2 id="registration-title" className={h2}>
                  {t("registrationTitle")}
                </h2>
                <dl className="mt-3 grid gap-3 md:grid-cols-3 md:gap-6">
                  {[
                    { label: t("registrationNumber"), value: registration.number },
                    { label: t("council"), value: registration.council },
                    { label: t("year"), value: registration.year?.toString() },
                  ].map(
                    (row) =>
                      row.value && (
                        <div key={row.label} className="min-w-0">
                          <dt className="text-[13px] leading-5 text-body md:text-sm">
                            {row.label}
                          </dt>
                          <dd className="text-sm leading-5 font-semibold break-words text-ink md:text-base md:leading-6">
                            {row.value}
                          </dd>
                        </div>
                      ),
                  )}
                </dl>
              </section>
            )}
            {questions.length > 0 && (
              <section id="faqs" aria-labelledby="faqs-title" className={section}>
                <h2 id="faqs-title" className={h2}>
                  {t("tabs.faqs")}
                </h2>
                <div className="mt-1 divide-y divide-line">
                  {questions.map((q, i) => (
                    <Question key={q.id} faq={q} name={entry.name} city={city} first={i === 0} />
                  ))}
                </div>
              </section>
            )}
            {similar.length > 0 && <Similar doctors={similar} city={city} now={now} />}
          </div>
          <aside className="hidden min-w-0 md:block">
            <div className="sticky top-[calc(var(--header-h)+1rem)]">
              <BookingPanel />
            </div>
          </aside>
        </div>
        <BookingBar />
      </article>
    </VisitProvider>
  );
}

async function Breadcrumb({ entry, city }: { entry: DoctorEntry; city: string | null }) {
  const t = await getTranslations("directory");
  const link = "inline-flex min-h-11 items-center hover:text-brand-blue hover:underline";
  const crumbs: ReactNode[] = [
    <Link key="home" href="/" className={link}>
      {t("clinic.home")}
    </Link>,
    <Link key="doctors" href="/doctors" className={link}>
      {t("doctors.title")}
    </Link>,
    ...(entry.speciality ? [entry.speciality] : []),
  ];
  return (
    <nav aria-label={t("clinic.breadcrumb")}>
      <ol className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-body md:text-sm">
        {crumbs.map((crumb, i) => (
          <li key={i} className="flex min-h-11 items-center gap-1.5">
            {crumb}
            <ChevronRight aria-hidden="true" className="size-4" />
          </li>
        ))}
        <li aria-current="page" className="flex min-h-11 items-center font-semibold text-ink">
          {city ?? entry.name}
          {city && <span className="sr-only">: {entry.name}</span>}
        </li>
      </ol>
    </nav>
  );
}

async function Identity({ entry }: { entry: DoctorEntry }) {
  const t = await getTranslations("directory.doctor");
  const td = await getTranslations("directory");
  const years = entry.years_experience;
  return (
    <header className="rounded-card border border-line bg-tint-blue-soft p-3.5 md:p-6">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 md:grid-rows-[auto_1fr] md:gap-x-6">
        <div className="md:row-span-2">
          <DoctorPhoto
            reference={entry.reference}
            photo={entry.photo ?? null}
            name={entry.name}
            alt={t("photoAlt", { name: entry.name })}
            className="size-22 text-2xl md:size-32 md:text-4xl lg:size-40"
          />
        </div>
        <div className="relative min-w-0">
          <div className="min-w-0">
            <h1
              id="entry-name"
              className="pr-13 text-xl leading-6 font-bold break-words text-ink md:pr-26 md:text-[28px] md:leading-9 lg:text-[32px] lg:leading-10"
            >
              {entry.name}
            </h1>
            {/* The badge follows the database's current verification, never anything on this page. */}
            <div className="mt-1.5">
              {entry.verification ? <VerifiedBadge /> : <RegisteredBadge />}
            </div>
            <p className="mt-1.5 text-sm leading-5 text-body max-md:pr-13 md:text-base md:leading-6">
              {entry.speciality && (
                <span className="font-semibold text-ink">{entry.speciality}</span>
              )}
              {entry.speciality && typeof years === "number" && " · "}
              {typeof years === "number" && td("experience", { years })}
            </p>
          </div>
          <div className="absolute top-0 right-0 flex flex-col gap-2 md:flex-row">
            <ShareButton name={entry.name} />
            <SaveDoctorButton reference={entry.reference} name={entry.name} />
          </div>
        </div>
        <div className="col-span-2 mt-3 grid gap-1.5 border-line max-md:border-t max-md:pt-3 md:col-span-1 md:col-start-2">
          {entry.qualifications && (
            <p className="flex items-start gap-2 text-sm leading-5 text-ink">
              <GraduationCap aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-body" />
              <span className="min-w-0 break-words">{entry.qualifications}</span>
            </p>
          )}
          {entry.languages && entry.languages.length > 0 && (
            <p className="flex items-start gap-2 text-sm leading-5 text-body">
              <Languages aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0 break-words">
                {td("languages", { list: entry.languages.join(", ") })}
              </span>
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-2 text-[13px] leading-5 text-body md:mt-1 md:border-t md:border-line md:pt-1 md:text-sm">
            <span>{entry.verification ? t("checkedByHcq") : t("registeredOnly")}</span>
            <CheckDialog />
          </div>
        </div>
      </div>
    </header>
  );
}

async function Treats({ conditions }: { conditions: { slug: string; en: string; hi: string }[] }) {
  const t = await getTranslations("directory.doctor");
  const hindi = (await getLocale()) === "hi";
  return (
    <>
      <h3 className="mt-3 text-sm leading-5 font-semibold text-ink md:mt-5 md:text-base">
        {t("treats")}
      </h3>
      <ul className="mt-2 flex flex-wrap gap-2">
        {conditions.map((c) => (
          <li
            key={c.slug}
            className="rounded-lg border border-line bg-tint-blue-soft px-3 py-1.5 text-sm leading-5 text-ink"
          >
            {hindi ? c.hi : c.en}
          </li>
        ))}
      </ul>
    </>
  );
}

async function ClinicRow({
  clinic,
  booking,
  now,
}: {
  clinic: PlaceClinic;
  booking: BookingClinic | undefined;
  now: Date;
}) {
  const t = await getTranslations("directory.doctor");
  const td = await getTranslations("directory");
  const format = await getFormatter();
  const address = clinic.address ? addressText(clinic.address) : (clinic.city ?? "");
  const directions = directionsUrl({ lat: clinic.lat, lng: clinic.lng, address });
  const today: Weekday = weekdayOf(istNow(now).date);
  const fee =
    clinic.fee_paise === undefined
      ? null
      : format.number(clinic.fee_paise / 100, {
          style: "currency",
          currency: "INR",
          maximumFractionDigits: 0,
        });
  const table = "max-w-md";
  return (
    <li className="py-3 md:py-4">
      <div className="flex gap-3">
        <ClinicLogo
          large
          reference={clinic.reference}
          logo={clinic.logo ?? null}
          name={clinic.name}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <h3 className="min-w-0 text-sm leading-5 font-semibold break-words text-ink md:text-base md:leading-6">
              <Link
                href={`/clinics/${clinic.reference}`}
                className="underline-offset-4 hover:text-brand-blue hover:underline"
              >
                {clinic.name}
              </Link>
            </h3>
            {fee && (
              <p className="shrink-0 text-sm leading-5 font-bold text-ink tabular-nums md:text-base md:leading-6">
                <span className="sr-only">{t("fee")}: </span>
                {fee}
              </p>
            )}
          </div>
          <p className="mt-0.5 text-[13px] leading-5 break-words text-body md:text-sm">
            {address}
            {clinic.lat !== undefined && clinic.lng !== undefined && (
              <DistanceAway lat={clinic.lat} lng={clinic.lng} />
            )}
          </p>
          <OpenLine clinic={clinic} now={now} />
          {/* Beside the page, the booking panel says it. */}
          {booking?.offer && <OfferLine offer={booking.offer} className="mt-1 md:hidden" />}
        </div>
      </div>
      <div className="md:pl-[5.25rem]">
        <ClinicTimings
          name={clinic.name}
          actions={
            directions && (
              <a
                href={directions}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
              >
                <Navigation aria-hidden="true" className="size-4" />
                {td("directions")}
                <span className="sr-only">: {clinic.name}</span>
              </a>
            )
          }
        >
          <h4 className="text-sm font-semibold text-ink">{t("doctorTimings")}</h4>
          <HoursTable
            week={clinic.week ?? null}
            today={today}
            emptyLabel={td("clinic.notHere")}
            className={table}
          />
          {clinic.has_hours && (
            <>
              <h4 className="mt-3 text-sm font-semibold text-ink">{t("clinicHours")}</h4>
              <HoursTable
                week={clinic.hours ?? null}
                today={today}
                emptyLabel={td("closedDay")}
                className={table}
              />
            </>
          )}
          <p className="mt-2 text-[13px] leading-5 text-body">{td("clinic.usualNote")}</p>
        </ClinicTimings>
        {/* Phones have no booking panel: with several clinics each one has its own way in. */}
        {booking?.action === "book" && (
          <ClinicBookButton clinic={clinic.reference} name={clinic.name} />
        )}
      </div>
    </li>
  );
}

/** "Open today, 9:00 AM to 9:00 PM" while that is still true; otherwise when the clinic opens next. */
async function OpenLine({ clinic, now }: { clinic: PlaceClinic; now: Date }) {
  const t = await getTranslations("directory");
  const format = await getFormatter();
  const day = (iso: string) =>
    format.dateTime(new Date(`${iso}T00:00:00+05:30`), { dateStyle: "medium" });
  const clock = (time: string) => format.dateTime(clockDate(time), TIME_FORMAT);
  const line = "mt-0.5 text-[13px] leading-5 md:text-sm";
  const { date } = istNow(now);
  if (clinic.closure && clinic.closure.starts_on <= addDays(date, 14))
    return (
      <p className={cn(line, "font-medium text-warning")}>
        {clinic.closure.ends_on
          ? t("closureUntil", {
              from: day(clinic.closure.starts_on),
              to: day(clinic.closure.ends_on),
            })
          : t("closure", { from: day(clinic.closure.starts_on) })}
      </p>
    );
  const state = openState(clinic, now);
  if (state.kind === "unknown") return null;
  if (state.kind !== "closed") {
    const ranges = clinicIntervals(clinic, date).map(([from, to]) =>
      t("doctor.range", { from: clock(from), to: clock(to) }),
    );
    return (
      <p className={cn(line, "font-medium text-available")}>
        {ranges.length > 0
          ? t("doctor.openToday", { hours: format.list(ranges, { type: "unit" }) })
          : t("openNow")}
      </p>
    );
  }
  const next = state.opensAt;
  return (
    <p className={cn(line, "text-body")}>
      {!next
        ? t("closedNow")
        : next.offset === 0
          ? t("clinic.opensToday", { time: clock(next.time) })
          : next.offset === 1
            ? t("clinic.opensTomorrow", { time: clock(next.time) })
            : t("clinic.opensNext", {
                day: t(`days.${weekdayOf(next.date)}`),
                time: clock(next.time),
              })}
    </p>
  );
}

async function Question({
  faq,
  name,
  city,
  first,
}: {
  faq: Faq;
  name: string;
  city: string | null;
  first: boolean;
}) {
  const t = await getTranslations("directory.doctor.faq");
  const format = await getFormatter();
  const rupees = (paise: number) =>
    format.number(paise / 100, { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  let question: string;
  let answer: string;
  switch (faq.id) {
    case "where":
      question = city ? t("whereQ", { name, city }) : t("whereAnyQ", { name });
      answer = t("whereA", {
        name,
        places: format.list(
          faq.places.map((p) => (p.address ? t("placeAt", { ...p }) : p.name)),
          { type: "conjunction" },
        ),
      });
      break;
    case "fee":
      question = t("feeQ");
      answer = faq.same
        ? t("feeSameA", { amount: rupees(faq.fees[0]?.paise ?? 0) })
        : t("feeA", {
            fees: format.list(
              faq.fees.map((f) => t("feeAt", { amount: rupees(f.paise), name: f.name })),
              { type: "conjunction" },
            ),
          });
      break;
    case "languages":
      question = t("languagesQ", { name });
      answer = t("languagesA", { name, list: format.list(faq.languages, { type: "conjunction" }) });
      break;
    case "online":
      question = t("onlineQ");
      answer = faq.offers ? t("onlineSoonA") : t("onlineNoA", { name });
  }
  return (
    <details open={first} className="group">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm leading-5 font-semibold text-ink md:text-base [&::-webkit-details-marker]:hidden">
        <h3 className="min-w-0">{question}</h3>
        <ChevronDown
          aria-hidden="true"
          className="size-5 shrink-0 group-open:rotate-180 motion-safe:transition-transform"
        />
      </summary>
      <p className="max-w-[70ch] pb-3 text-sm leading-[22px] break-words text-body md:text-base md:leading-7">
        {answer}
      </p>
    </details>
  );
}

async function Similar({
  doctors,
  city,
  now,
}: {
  doctors: SimilarDoctor[];
  city: string | null;
  now: Date;
}) {
  const t = await getTranslations("directory.doctor");
  const format = await getFormatter();
  const next = (iso: string) => {
    const date = new Date(iso);
    const time = format.dateTime(date, TIME_FORMAT);
    const offset = dayOffset(iso, now);
    return offset === 0
      ? t("similarToday", { time })
      : offset === 1
        ? t("similarTomorrow", { time })
        : t("similarDay", {
            day: format.dateTime(date, {
              weekday: "short",
              day: "numeric",
              month: "short",
              timeZone: "Asia/Kolkata",
            }),
            time,
          });
  };
  return (
    <section id="similar" aria-labelledby="similar-title" className={section}>
      <h2 id="similar-title" className={h2}>
        {city ? t("similarTitle", { city }) : t("similarAnyTitle")}
      </h2>
      <ul className="mt-3 grid gap-3 md:gap-4 lg:grid-cols-3">
        {doctors.map((d) => (
          <li
            key={d.reference}
            className="flex min-w-0 flex-col gap-3 rounded-card border border-line p-3 md:p-4"
          >
            <div className="flex items-center gap-3">
              <DoctorPhoto
                reference={d.reference}
                photo={d.photo ?? null}
                name={d.name}
                alt=""
                className="size-12"
              />
              <div className="min-w-0">
                <h3 className="text-sm leading-5 font-semibold break-words text-ink md:text-base">
                  <ProfileLink type="doctor" reference={d.reference}>
                    {d.name}
                  </ProfileLink>
                </h3>
                {d.speciality && (
                  <p className="text-[13px] leading-5 text-body md:text-sm">{d.speciality}</p>
                )}
              </div>
            </div>
            {(d.fee_paise !== undefined || d.next_slot) && (
              <p className="mt-auto flex flex-wrap items-baseline justify-between gap-x-3 border-t border-line pt-2 text-sm leading-5">
                {d.fee_paise !== undefined && (
                  <span className="font-bold text-ink tabular-nums">
                    <span className="sr-only">{t("fee")}: </span>
                    {format.number(d.fee_paise / 100, {
                      style: "currency",
                      currency: "INR",
                      maximumFractionDigits: 0,
                    })}
                  </span>
                )}
                {d.next_slot && new Date(d.next_slot) > now && (
                  <span className="text-[13px] font-medium text-available">
                    {next(d.next_slot)}
                  </span>
                )}
              </p>
            )}
            <Button asChild variant="outline" className="border-line">
              <Link href={`/doctors/${d.reference}`}>
                {t("viewProfile")}
                <span className="sr-only">: {d.name}</span>
              </Link>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
