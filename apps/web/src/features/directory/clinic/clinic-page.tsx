import { Suspense, type ReactNode } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Info,
  MapPin,
  Navigation,
  Phone,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { headers } from "next/headers";
import { getFormatter, getTranslations } from "next-intl/server";
import type { DirectoryEntry, DirectoryPlaces } from "@acurexpress/db/directory";
import { Button, cn } from "@acurexpress/ui";
import { ClinicLogo } from "@/features/appointments/detail-client";
import { bookingOpen } from "@/features/booking/open";
import { Link } from "@/i18n/navigation";
import { HERO_PHOTOS } from "../components/gallery-size";
import { PhotoGallery, type GalleryLabels } from "../components/photo-gallery";
import { addressText, directionsUrl, formatPhone, telHref } from "../links";
import { cachedEntry, cachedPlaces, directoryGate, entryFor } from "../server";
import { cardDoctor } from "./card";
import { cardClass, InfoChip, OpenChip } from "./chips";
import { CopyAddress } from "./copy-address";
import { DoctorList } from "./doctor-list";
import { HoursCard } from "./hours-card";
import { LazyMap } from "./lazy-map";
import { SectionNav } from "./section-nav";
import { istNow, openState, weekdayOf } from "./time";

type ClinicEntry = Extract<DirectoryEntry, { type: "clinic" }>;
type ClinicPlaces = Extract<DirectoryPlaces, { type: "clinic" }>;

/** D2: qualification, experience and languages come from each doctor's own cached entry, for small clinics only. */
const DETAILS_UP_TO = 12;
const DEVANAGARI = /[\u0900-\u097F]/;
const h2 =
  "flex items-center gap-2 text-[17px] leading-6 font-bold text-ink md:text-xl md:leading-7";

/** The buttons beside the name: one row on most phones, wrapping where the words are longer. */
const action =
  "flex-auto gap-1 px-2 min-[380px]:gap-1.5 min-[380px]:px-2.5 md:min-h-12 md:px-3 md:text-base";

/** The clinic page (docs/specs/patient-ui-p1-clinic-and-booking.md §6). Reads and rate limit as in L1 and C6. */
export function ClinicDetailsPage({ params }: { params: Promise<{ reference: string }> }) {
  return (
    <div className="bg-[var(--page-bg-partner)]">
      <div className="mx-auto max-w-[1232px] px-4 py-3 md:py-6">
        <Suspense
          fallback={
            <div aria-hidden="true" className="grid gap-4">
              <div className="h-56 animate-pulse rounded-card bg-tint-blue motion-reduce:animate-none md:h-90" />
              <div className="h-40 animate-pulse rounded-card bg-panel motion-reduce:animate-none" />
            </div>
          }
        >
          <Clinic params={params} />
        </Suspense>
      </div>
    </div>
  );
}

async function BackToResults() {
  const t = await getTranslations("directory.clinic");
  return (
    <Link
      href="/clinics"
      className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      {t("backToResults")}
    </Link>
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

async function Clinic({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  const t = await getTranslations("directory");
  const gate = await directoryGate();
  // C6: the places read runs with the entry, after the one rate-limit count.
  const [entry, places] =
    gate === "ok"
      ? await Promise.all([entryFor("clinic", reference), cachedPlaces(reference)])
      : [null, null];
  if (gate === "limited")
    return (
      <Notice alert>
        <p className="text-ink">{t("tooMany")}</p>
      </Notice>
    );
  if (entry === null)
    return (
      <Notice alert>
        <p className="font-semibold text-ink">{t("unavailable")}</p>
        <BackToResults />
      </Notice>
    );
  if (entry === "missing" || entry.type !== "clinic")
    return (
      <Notice>
        <h1 className="text-2xl font-bold text-ink">{t("notAvailableTitle")}</h1>
        <p className="text-body">{t("notAvailableBody")}</p>
        <BackToResults />
      </Notice>
    );

  const roster = places?.type === "clinic" ? places : null;
  const [requestHeaders, open, details] = await Promise.all([
    headers(),
    // BP0a B1 / TC-1: read per request, never cached.
    bookingOpen(),
    roster && roster.doctors.length <= DETAILS_UP_TO
      ? Promise.all(roster.doctors.map((d) => cachedEntry(d.reference)))
      : Promise.resolve([]),
  ]);
  return (
    <ClinicView
      entry={entry}
      places={roster}
      details={details}
      open={open}
      nonce={requestHeaders.get("x-nonce") ?? undefined}
      now={new Date()}
    />
  );
}

/** The page for one loaded clinic. Renders only: every rule it shows was decided by the database or in card.ts. */
export async function ClinicView({
  entry,
  places,
  details,
  open,
  nonce,
  now,
}: {
  entry: ClinicEntry;
  /** null: the doctor list could not be read. */
  places: ClinicPlaces | null;
  details: Awaited<ReturnType<typeof cachedEntry>>[];
  open: boolean;
  nonce?: string | undefined;
  now: Date;
}) {
  const t = await getTranslations("directory");
  const tEmergency = await getTranslations("emergency");
  const format = await getFormatter();
  const date = (iso: string) =>
    format.dateTime(new Date(`${iso}T00:00:00+05:30`), { dateStyle: "medium" });
  const address = addressText(entry.address);
  const directions = directionsUrl({ lat: entry.lat, lng: entry.lng, address });
  const tel = telHref(entry.phone);
  const pin =
    typeof entry.lat === "number" && typeof entry.lng === "number"
      ? { lat: entry.lat, lng: entry.lng }
      : null;
  const today = weekdayOf(istNow(now).date);
  const state = openState(entry, now);
  const doctors = (places?.doctors ?? []).map((d, i) => {
    const more = details[i];
    return cardDoctor(d, entry, {
      open,
      now,
      details: more && more !== "missing" && more.type === "doctor" ? more : null,
    });
  });
  const total = Math.max(places?.total ?? 0, doctors.length);
  const about = await aboutLists(entry);
  const hasAbout = !!entry.description || about.length > 0;
  const photos = (entry.photos ?? []).map((p) => p.id);
  const labels = await photoLabels(photos, entry.name);
  // Up to five photos are already all at the top of the page; the section is for the rest.
  const photoSection = photos.length > HERO_PHOTOS;
  const directionsLabel = pin ? t("directions") : t("directionsByAddress");
  const sections = [
    { id: "doctors", label: t("clinic.tabDoctors") },
    ...(hasAbout ? [{ id: "about", label: t("clinic.tabAbout") }] : []),
    ...(photoSection ? [{ id: "photos", label: t("clinic.tabPhotos") }] : []),
    { id: "location", label: t("clinic.tabLocation") },
  ];

  return (
    <article aria-labelledby="entry-name" className="grid grid-cols-[minmax(0,1fr)] gap-3 md:gap-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 max-md:-my-2.5">
        <BackToResults />
        <nav aria-label={t("clinic.breadcrumb")} className="hidden md:block">
          <ol className="flex items-center gap-1.5 text-sm text-body">
            <li>
              <Link href="/" className="inline-block py-1 hover:text-brand-blue hover:underline">
                {t("clinic.home")}
              </Link>
            </li>
            <ChevronRight aria-hidden="true" className="size-4" />
            <li>
              <Link
                href="/clinics"
                className="inline-block py-1 hover:text-brand-blue hover:underline"
              >
                {t("clinics.title")}
              </Link>
            </li>
            <ChevronRight aria-hidden="true" className="size-4" />
            <li aria-current="page" className="max-w-72 truncate font-medium text-ink">
              {entry.name}
            </li>
          </ol>
        </nav>
      </div>

      {photos.length > 0 && (
        <PhotoGallery
          variant="hero"
          reference={entry.reference}
          photoIds={photos}
          labels={labels}
          viewAll={t("gallery.viewAll", { count: photos.length })}
        />
      )}

      <header className={cn(cardClass, "overflow-hidden")}>
        {photos.length === 0 && (
          <div aria-hidden="true" className="h-14 bg-tint-blue-strong md:h-20" />
        )}
        <div
          className={cn(
            "grid gap-3 p-3.5 md:gap-4 md:p-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-8",
            photos.length === 0 && "-mt-10 md:-mt-14",
          )}
        >
          <div className="grid gap-3">
            <div
              className={cn(
                "flex gap-3 md:gap-4",
                photos.length === 0 ? "flex-col items-start" : "items-start md:items-center",
              )}
            >
              <ClinicLogo
                large
                reference={entry.reference}
                logo={entry.logo ?? null}
                name={entry.name}
              />
              <div className="min-w-0">
                <h1
                  id="entry-name"
                  className="text-xl leading-7 font-bold break-words text-ink md:text-[32px] md:leading-10"
                >
                  {entry.name}
                </h1>
                <p className="mt-1 flex items-start gap-1.5 text-sm leading-5 text-body md:text-[15px] md:leading-6">
                  <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0 md:mt-1" />
                  <span>
                    <span className="sr-only">{t("addressLabel")}: </span>
                    {address}
                  </span>
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <OpenChip state={state} />
              {(entry.specialities ?? []).map((s) => (
                <InfoChip key={s}>{s}</InfoChip>
              ))}
            </div>
          </div>
          <div
            className={cn(
              "flex flex-wrap gap-2 lg:grid lg:w-56 lg:grid-cols-1",
              photos.length === 0 && "lg:mt-14",
            )}
          >
            {doctors.length > 0 && (
              <Button asChild className={action}>
                <a href="#doctors">{t("clinic.seeDoctors")}</a>
              </Button>
            )}
            {tel && (
              <Button asChild variant="outline" className={action}>
                <a href={tel}>
                  <Phone aria-hidden="true" />
                  {t("call")}
                </a>
              </Button>
            )}
            {directions && (
              <Button asChild variant="outline" className={action}>
                <a href={directions} target="_blank" rel="noopener noreferrer">
                  <Navigation aria-hidden="true" />
                  {t("clinic.directionsShort")}
                </a>
              </Button>
            )}
          </div>
        </div>
        {entry.closure && (
          <p className="flex items-start gap-2 border-t border-warning-line bg-tint-amber px-4 py-3 text-sm leading-5 font-medium text-warning-ink md:px-6 md:text-[15px] md:leading-6">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
            {entry.closure.ends_on
              ? t("closureUntil", {
                  from: date(entry.closure.starts_on),
                  to: date(entry.closure.ends_on),
                })
              : t("closure", { from: date(entry.closure.starts_on) })}
          </p>
        )}
      </header>

      <SectionNav label={t("clinic.sections")} sections={sections} />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
        <section id="doctors" aria-labelledby="clinic-doctors" className="min-w-0 scroll-mt-32">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 pb-2 md:pb-3">
            <h2 id="clinic-doctors" className={h2}>
              {t("places.doctorsTitle")}
            </h2>
            {total > 0 && (
              <p className="text-sm text-body">{t("clinic.doctorCount", { count: total })}</p>
            )}
          </div>
          {places === null ? (
            <div role="status" className={cn(cardClass, "p-5")}>
              <p className="text-ink">{t("clinic.doctorsFailed")}</p>
              <a
                href=""
                className="inline-flex min-h-11 items-center font-semibold text-brand-blue underline"
              >
                {t("retry")}
              </a>
            </div>
          ) : doctors.length === 0 ? (
            <p className={cn(cardClass, "p-5 text-body")}>{t("clinic.noDoctors")}</p>
          ) : (
            <>
              <DoctorList
                doctors={doctors}
                clinicReference={entry.reference}
                tel={tel}
                today={today}
              />
              {total > doctors.length && (
                <p className="mt-3 text-sm text-body">
                  {t("places.more", { count: total - doctors.length })}
                </p>
              )}
              {doctors.some((d) => d.verified) && (
                <p className="mt-3 flex gap-2 rounded-xl bg-tint-blue p-3 text-[13px] leading-[18px] text-deep-blue">
                  <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
                  {t("clinic.trust")}
                </p>
              )}
            </>
          )}
        </section>

        <div className="grid min-w-0 content-start gap-4 self-start md:gap-5 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:[@media(min-height:860px)]:sticky lg:[@media(min-height:860px)]:top-[calc(var(--header-h)+4rem)]">
          <section aria-labelledby="visit-title" className={cn(cardClass, "p-3.5 md:p-5")}>
            <h2 id="visit-title" className={cn(h2, "lg:text-lg")}>
              <MapPin aria-hidden="true" className="size-5 text-brand-blue" />
              {t("clinic.visitTitle")}
            </h2>
            {address && (
              <div className="mt-1 flex items-center justify-between gap-2">
                <p className="min-w-0 py-2 text-sm leading-5 break-words text-ink md:text-[15px] md:leading-6">
                  {address}
                </p>
                <CopyAddress address={address} />
              </div>
            )}
            {tel && entry.phone && (
              <p className="border-t border-line pt-1 text-sm leading-5 text-body max-lg:-mb-2 md:text-[15px] md:leading-6">
                <a
                  href={tel}
                  className="inline-flex min-h-11 items-center gap-2 font-semibold text-brand-blue tabular-nums underline-offset-4 hover:underline"
                >
                  <Phone aria-hidden="true" className="size-4" />
                  {t("call")} {formatPhone(entry.phone)}
                </a>
              </p>
            )}
            {entry.appointment_instructions && (
              <div className="mt-3 rounded-xl bg-tint-blue p-3">
                <h3 className="text-sm font-semibold text-deep-blue">
                  {t("clinicAbout.instructions")}
                </h3>
                <p className="mt-0.5 text-sm leading-5 whitespace-pre-line text-ink">
                  {entry.appointment_instructions}
                </p>
              </div>
            )}
          </section>
          <HoursCard
            schedule={{
              hours: entry.hours,
              special_days: entry.special_days,
              closure: entry.closure,
            }}
            state={state}
            today={today}
          />
          <p className="flex gap-2.5 rounded-xl border border-warning-line bg-tint-amber p-3 text-sm leading-5 font-medium text-warning-ink">
            <TriangleAlert aria-hidden="true" className="size-5 shrink-0" />
            {tEmergency("message")}
          </p>
        </div>

        <div className="grid min-w-0 content-start gap-3 md:gap-5">
          {hasAbout && (
            <section
              id="about"
              aria-labelledby="about-title"
              className={cn(cardClass, "scroll-mt-32 p-3.5 md:p-5")}
            >
              <h2 id="about-title" className={h2}>
                <Info aria-hidden="true" className="size-5 text-brand-blue" />
                {t("clinicAbout.title")}
              </h2>
              {entry.description && (
                <p className="mt-2 max-w-[70ch] text-sm leading-5 whitespace-pre-line text-ink md:text-[15px] md:leading-6">
                  {entry.description}
                </p>
              )}
              {about.map((list) => (
                <div key={list.title} className="mt-4">
                  <h3 className="text-sm leading-5 font-semibold text-ink">{list.title}</h3>
                  <ul className="mt-2 flex flex-wrap gap-2 text-sm leading-5">
                    {list.items.map((c) => (
                      <li
                        key={c.key}
                        lang={DEVANAGARI.test(c.label) ? "hi" : undefined}
                        className="flex max-w-full items-start gap-1.5 rounded-lg bg-page px-2.5 py-1.5 text-ink"
                      >
                        <Check
                          aria-hidden="true"
                          className="mt-0.5 size-4 shrink-0 text-green-ink"
                        />
                        <span className="min-w-0 break-words">{c.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}
          {photoSection && (
            <PhotoGallery
              reference={entry.reference}
              photoIds={photos}
              labels={{ ...labels, title: t("gallery.all") }}
              className="scroll-mt-32"
            />
          )}
          <section
            id="location"
            aria-labelledby="location-title"
            className={cn(cardClass, "scroll-mt-32 p-3.5 md:p-5")}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <h2 id="location-title" className={h2}>
                <MapPin aria-hidden="true" className="size-5 text-brand-blue" />
                {t("clinic.locationTitle")}
              </h2>
              {directions && (
                <Button asChild variant="outline">
                  <a href={directions} target="_blank" rel="noopener noreferrer">
                    <Navigation aria-hidden="true" />
                    {directionsLabel}
                  </a>
                </Button>
              )}
            </div>
            {/* The address is under the name and in "Visit this clinic"; without a map it is needed here too. */}
            {!pin && (
              <p className="mt-2 text-sm leading-5 text-ink md:text-[15px] md:leading-6">
                {address}
              </p>
            )}
            {pin && (
              <div className="mt-3">
                <LazyMap
                  point={{ id: entry.reference, lat: pin.lat, lng: pin.lng, title: entry.name }}
                  {...(nonce ? { nonce } : {})}
                />
              </div>
            )}
          </section>
        </div>
      </div>
    </article>
  );
}

/** C11 §6.5: photo labels, translated on the server. */
async function photoLabels(ids: string[], name: string): Promise<GalleryLabels> {
  const t = await getTranslations("directory.gallery");
  const total = ids.length;
  return {
    title: t("title"),
    alts: ids.map((_, i) => t("alt", { n: i + 1, name })),
    opens: ids.map((_, i) => t("open", { n: i + 1, total })),
    counters: ids.map((_, i) => t("counter", { n: i + 1, total })),
    previous: t("previous"),
    next: t("next"),
    close: t("close"),
  };
}

/** C2b-1 and C11 §5.4: facilities and accessibility, the clinic's own tags after the fixed options. */
async function aboutLists(entry: ClinicEntry) {
  const t = await getTranslations("directory.clinicAbout");
  const list = (group: "facilities" | "accessibility", keys?: string[], own?: string[]) => [
    ...(keys ?? [])
      .filter((k) => t.has(`${group}.${k}` as never))
      .map((k) => ({ key: k, label: t(`${group}.${k}` as never) as string })),
    ...(own ?? []).map((tag) => ({ key: `custom:${tag}`, label: tag })),
  ];
  return [
    {
      title: t("facilitiesTitle"),
      items: list("facilities", entry.facilities, entry.custom_facilities),
    },
    {
      title: t("accessibilityTitle"),
      items: list("accessibility", entry.accessibility, entry.custom_accessibility),
    },
  ].filter((l) => l.items.length > 0);
}
