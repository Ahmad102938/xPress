import { Suspense } from "react";
import {
  Clock,
  Info,
  MapPin,
  Navigation,
  Phone,
  ShieldCheck,
  Stethoscope,
  Video,
} from "lucide-react";
import { headers } from "next/headers";
import { getFormatter, getTranslations } from "next-intl/server";
import { getFlags } from "@acurexpress/core";
import type { DirectoryEntry, DirectoryType } from "@acurexpress/db/directory";
import { RegisteredBadge, VerifiedBadge } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import {
  addressText,
  DIRECTORY_PATHS,
  directionsUrl,
  formatPhone,
  REFERENCE_PREFIX,
  telHref,
} from "../links";
import { cachedEntry, cachedPlaces, directoryGate } from "../server";
import { ClinicDoctors, DoctorPlaces } from "./places";
import { DirectoryMap } from "./directory-map";

const action =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-line px-4 font-semibold text-ink hover:border-brand-blue hover:text-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none";
const DAYS = ["1", "2", "3", "4", "5", "6", "7"] as const;

/** The entry for a reference on this page's type, "missing", or null (directory unavailable). */
export async function entryFor(
  type: DirectoryType,
  reference: string,
): Promise<DirectoryEntry | "missing" | null> {
  if (!reference.startsWith(REFERENCE_PREFIX[type])) return "missing";
  return cachedEntry(reference);
}

/** A details page (docs/specs/listing-l1-public-directory.md §3, §6.1). */
export function DirectoryDetailsPage({
  type,
  params,
}: {
  type: DirectoryType;
  params: Promise<{ reference: string }>;
}) {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6">
      <Suspense
        fallback={
          <div
            aria-hidden="true"
            className="h-64 animate-pulse rounded-lg bg-tint-blue-soft motion-reduce:animate-none"
          />
        }
      >
        <Details type={type} params={params} />
      </Suspense>
    </div>
  );
}

async function Details({
  type,
  params,
}: {
  type: DirectoryType;
  params: Promise<{ reference: string }>;
}) {
  const { reference } = await params;
  const t = await getTranslations("directory");
  const format = await getFormatter();
  const gate = await directoryGate();
  // C6: the places read runs with the entry, after the one rate-limit count.
  const [entry, places] =
    gate === "ok"
      ? await Promise.all([
          entryFor(type, reference),
          type === "shop" ? Promise.resolve(null) : cachedPlaces(reference),
        ])
      : [null, null];
  const back = (
    <Link
      href={DIRECTORY_PATHS[type]}
      className="inline-flex min-h-11 items-center font-semibold text-brand-blue underline"
    >
      {t("back")}
    </Link>
  );
  if (gate === "limited")
    return (
      <p role="alert" className="rounded-lg bg-tint-cream p-4">
        {t("tooMany")}
      </p>
    );
  if (entry === null)
    return (
      <div role="alert" className="rounded-lg border border-line bg-panel p-4">
        <p className="font-semibold">{t("unavailable")}</p>
        {back}
      </div>
    );
  if (entry === "missing")
    return (
      <div className="rounded-lg border border-line bg-panel p-6">
        <h1 className="text-xl font-bold">{t("notAvailableTitle")}</h1>
        <p className="mt-1 text-body">{t("notAvailableBody")}</p>
        {back}
      </div>
    );

  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const address = entry.type !== "doctor" ? addressText(entry.address) : "";
  const directions =
    entry.type !== "doctor" ? directionsUrl({ lat: entry.lat, lng: entry.lng, address }) : null;
  const tel = entry.type !== "doctor" ? telHref(entry.phone) : null;
  const pin =
    typeof entry.lat === "number" && typeof entry.lng === "number"
      ? { lat: entry.lat, lng: entry.lng }
      : null;
  const date = (iso: string) =>
    format.dateTime(new Date(`${iso}T00:00:00+05:30`), { dateStyle: "medium" });

  return (
    <article aria-labelledby="entry-name" className="flex flex-col gap-4">
      {back}
      <header className="rounded-lg border border-line bg-panel p-4">
        <div className="flex items-center gap-3">
          {entry.type !== "doctor" && entry.logo && (
            // eslint-disable-next-line @next/next/no-img-element -- our own small image route, already sized
            <img
              src={`/api/directory/logo/${entry.reference}?v=${entry.logo}`}
              alt={t("logoAlt", { name: entry.name })}
              width={64}
              height={64}
              className="size-16 shrink-0 rounded-lg border border-line bg-panel object-contain"
            />
          )}
          <h1 id="entry-name" className="min-w-0 text-2xl font-bold text-ink">
            {entry.name}
          </h1>
        </div>
        {entry.type === "doctor" ? (
          <div className="mt-2 flex flex-col gap-1.5">
            {entry.verification ? (
              <>
                <VerifiedBadge className="self-start" />
                <p className="text-sm text-body">{t("verifiedExplain")}</p>
              </>
            ) : (
              <RegisteredBadge className="self-start" />
            )}
            {entry.speciality && (
              <p className="flex items-center gap-1.5 text-ink">
                <Stethoscope aria-hidden="true" className="size-4 text-muted" />
                {entry.speciality}
              </p>
            )}
            {entry.qualifications && <p className="text-body">{entry.qualifications}</p>}
            {typeof entry.years_experience === "number" && (
              <p className="text-body">{t("experience", { years: entry.years_experience })}</p>
            )}
            {entry.languages && entry.languages.length > 0 && (
              <p className="text-body">{t("languages", { list: entry.languages.join(", ") })}</p>
            )}
            <p className="flex items-center gap-1.5 text-body">
              {entry.online_only ? (
                <Video aria-hidden="true" className="size-4 text-muted" />
              ) : (
                <MapPin aria-hidden="true" className="size-4 text-muted" />
              )}
              {entry.online_only
                ? t("onlineConsultation")
                : entry.consult_mode === "both"
                  ? `${entry.city ?? ""} · ${t("alsoOnline")}`
                  : entry.city}
            </p>
            <p className="mt-2 rounded-md bg-tint-blue-soft p-3 text-sm text-ink">
              {getFlags().clinicBooking ? t("bookingAtClinic") : t("bookingSoon")}
            </p>
          </div>
        ) : (
          <div className="mt-2 flex flex-col gap-1.5">
            <p className="flex items-start gap-1.5 text-body">
              <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted" />
              <span>
                <span className="sr-only">{t("addressLabel")}: </span>
                {address}
              </span>
            </p>
            {entry.type === "shop" && entry.licence_checked_on && (
              <p className="flex items-center gap-1.5 text-sm text-ink">
                <ShieldCheck aria-hidden="true" className="size-4 text-brand-blue" />
                {t("licenceChecked", { date: date(entry.licence_checked_on) })}
              </p>
            )}
            {entry.type === "clinic" && entry.specialities && entry.specialities.length > 0 && (
              <p className="text-body">{entry.specialities.join(", ")}</p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              {tel && entry.phone && (
                <a href={tel} className={action}>
                  <Phone aria-hidden="true" className="size-4" />
                  {t("call")} {formatPhone(entry.phone)}
                </a>
              )}
              {directions && (
                <a href={directions} target="_blank" rel="noopener noreferrer" className={action}>
                  <Navigation aria-hidden="true" className="size-4" />
                  {pin ? t("directions") : t("directionsByAddress")}
                </a>
              )}
            </div>
          </div>
        )}
      </header>

      {(entry.type === "shop" || (entry.type === "clinic" && entry.has_hours === true)) && (
        <section
          aria-labelledby="hours-title"
          className="rounded-lg border border-line bg-panel p-4"
        >
          <h2 id="hours-title" className="flex items-center gap-2 text-lg font-bold">
            <Clock aria-hidden="true" className="size-5 text-brand-blue" />
            {t("hoursTitle")}
          </h2>
          <p className="mt-1 text-sm font-semibold">
            {entry.has_hours
              ? entry.open_now
                ? t("openNow")
                : t("closedNow")
              : t("hoursNotListed")}
          </p>
          {entry.closure && (
            <p className="mt-1 text-sm text-ink">
              {entry.closure.ends_on
                ? t("closureUntil", {
                    from: date(entry.closure.starts_on),
                    to: date(entry.closure.ends_on),
                  })
                : t("closure", { from: date(entry.closure.starts_on) })}
            </p>
          )}
          {entry.has_hours && (
            <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
              {DAYS.map((d) => {
                const intervals = (entry.hours ?? {})[d] ?? [];
                return (
                  <div key={d} className="flex justify-between gap-3 border-b border-line py-1">
                    <dt className="text-body">{t(`days.${d}`)}</dt>
                    <dd className="text-ink">
                      {intervals.length === 0
                        ? t("closedDay")
                        : intervals.map(([a, b]) => `${a}-${b}`).join(", ")}
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
          {(entry.special_days ?? []).length > 0 && (
            <ul className="mt-2 text-sm text-body">
              {(entry.special_days ?? []).map((s) => (
                <li key={s.on_date}>
                  {s.closed
                    ? t("specialClosed", { date: date(s.on_date), label: s.label })
                    : t("specialOpen", {
                        date: date(s.on_date),
                        label: s.label,
                        hours: s.intervals.map(([a, b]) => `${a}-${b}`).join(", "),
                      })}
                </li>
              ))}
            </ul>
          )}
          {entry.type === "shop" && <p className="mt-3 text-sm text-body">{t("stockConfirm")}</p>}
        </section>
      )}
      {entry.type === "clinic" && entry.has_hours !== true && (
        <p className="text-sm text-body">{t("clinicTimings")}</p>
      )}
      {entry.type === "clinic" && places?.type === "clinic" && (
        <ClinicDoctors
          places={places}
          clinicReference={entry.reference}
          booking={getFlags().clinicBooking}
        />
      )}
      {entry.type === "clinic" && <ClinicAbout entry={entry} />}
      {entry.type === "doctor" && entry.biography && (
        <section
          aria-labelledby="doctor-about"
          className="rounded-lg border border-line bg-panel p-4"
        >
          <h2 id="doctor-about" className="flex items-center gap-2 text-lg font-bold">
            <Info aria-hidden="true" className="size-5 text-brand-blue" />
            {t("doctorAbout")}
          </h2>
          <p className="mt-2 whitespace-pre-line text-ink">{entry.biography}</p>
        </section>
      )}

      {entry.type === "doctor" && places?.type === "doctor" && (
        <DoctorPlaces
          places={places}
          doctorReference={entry.reference}
          booking={getFlags().clinicBooking}
        />
      )}
      {entry.type !== "doctor" && pin && (
        <section aria-labelledby="map-title">
          <h2 id="map-title" className="sr-only">
            {t("map.label")}
          </h2>
          <DirectoryMap
            points={[{ id: entry.reference, lat: pin.lat, lng: pin.lng, title: entry.name }]}
            nonce={nonce}
            className="h-80"
          />
        </section>
      )}
    </article>
  );
}

/** C2b-1: the clinic's own profile (description, appointment instructions, facilities, accessibility). */
async function ClinicAbout({ entry }: { entry: Extract<DirectoryEntry, { type: "clinic" }> }) {
  const t = await getTranslations("directory.clinicAbout");
  const facilities = (entry.facilities ?? []).filter((k) => t.has(`facilities.${k}` as never));
  const access = (entry.accessibility ?? []).filter((k) => t.has(`accessibility.${k}` as never));
  if (!entry.description && !entry.appointment_instructions && !facilities.length && !access.length)
    return null;
  return (
    <section aria-labelledby="about-title" className="rounded-lg border border-line bg-panel p-4">
      <h2 id="about-title" className="flex items-center gap-2 text-lg font-bold">
        <Info aria-hidden="true" className="size-5 text-brand-blue" />
        {t("title")}
      </h2>
      {entry.description && <p className="mt-2 text-ink">{entry.description}</p>}
      {entry.appointment_instructions && (
        <div className="mt-3">
          <h3 className="text-sm font-bold text-ink">{t("instructions")}</h3>
          <p className="mt-1 text-sm text-body">{entry.appointment_instructions}</p>
        </div>
      )}
      {facilities.length > 0 && (
        <div className="mt-3">
          <h3 className="text-sm font-bold text-ink">{t("facilitiesTitle")}</h3>
          <ul className="mt-1 flex flex-wrap gap-2 text-sm">
            {facilities.map((k) => (
              <li key={k} className="rounded-md bg-tint-blue px-2 py-1 text-deep-blue">
                {t(`facilities.${k}` as never)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {access.length > 0 && (
        <div className="mt-3">
          <h3 className="text-sm font-bold text-ink">{t("accessibilityTitle")}</h3>
          <ul className="mt-1 flex flex-wrap gap-2 text-sm">
            {access.map((k) => (
              <li key={k} className="rounded-md bg-tint-blue px-2 py-1 text-deep-blue">
                {t(`accessibility.${k}` as never)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
