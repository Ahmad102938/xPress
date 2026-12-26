import { Building2, Clock, Stethoscope, Video } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import type { DirectoryPlaces } from "@acurexpress/db/directory";
import { RegisteredBadge, VerifiedBadge } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { DIRECTORY_PATHS } from "../links";

/**
 * C6 (docs/specs/clinic-c6-public-roster.md §3, §5): a clinic's doctors and a doctor's places. Only data the
 * database marks public. BP0a B1: "Book a visit" shows only when booking is open (flag and database switch) AND
 * the database marks that doctor-at-clinic bookable, always with "Pay at the clinic".
 */
type Week = Record<string, [string, string][]>;
const DAYS = ["1", "2", "3", "4", "5", "6", "7"] as const;

async function WeekLines({ week }: { week: Week | undefined }) {
  const t = await getTranslations("directory");
  const days = DAYS.filter((d) => (week?.[d] ?? []).length > 0);
  if (!week || days.length === 0)
    return <p className="text-sm text-body">{t("places.noTimings")}</p>;
  return (
    <dl className="grid gap-0.5 text-sm">
      {days.map((d) => (
        <div key={d} className="flex flex-wrap gap-x-2">
          <dt className="w-24 text-body">{t(`days.${d}`)}</dt>
          <dd className="text-ink">{(week[d] ?? []).map(([a, b]) => `${a}-${b}`).join(", ")}</dd>
        </div>
      ))}
    </dl>
  );
}

/** BP0a B1: the Book button always comes with the pay-at-the-clinic line. */
async function BookAction({ children }: { children: React.ReactNode }) {
  const t = await getTranslations("directory");
  return (
    <div className="mt-1 flex flex-col gap-1">
      {children}
      <p className="text-sm text-body">{t("payAtClinic")}</p>
    </div>
  );
}

async function feeFormatter() {
  const format = await getFormatter();
  const t = await getTranslations("directory.places");
  return (paise: number | undefined) =>
    paise === undefined
      ? null
      : t("fee", {
          amount: format.number(paise / 100, {
            style: "currency",
            currency: "INR",
            maximumFractionDigits: 0,
          }),
        });
}

export async function ClinicDoctors({
  places,
  clinicReference,
  booking,
}: {
  places: Extract<DirectoryPlaces, { type: "clinic" }>;
  clinicReference: string;
  /** BP0a: bookingOpen() for this request (flag and database switch). */
  booking: boolean;
}) {
  const t = await getTranslations("directory.places");
  const fee = await feeFormatter();
  return (
    <section
      aria-labelledby="clinic-doctors"
      className="rounded-lg border border-line bg-panel p-4"
    >
      <h2 id="clinic-doctors" className="flex items-center gap-2 text-lg font-bold">
        <Stethoscope aria-hidden="true" className="size-5 text-brand-blue" />
        {t("doctorsTitle")}
      </h2>
      {places.doctors.length === 0 ? (
        <p className="mt-2 text-body">{t("noDoctors")}</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-body">{booking ? t("timesNoteOpen") : t("timesNote")}</p>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {places.doctors.map((d) => (
              <li
                key={d.reference}
                className="flex flex-col gap-1.5 rounded-lg border border-line p-3"
              >
                <Link
                  href={`${DIRECTORY_PATHS.independent_doctor}/${d.reference}`}
                  className="font-semibold text-brand-blue underline-offset-4 hover:underline"
                >
                  {d.name}
                </Link>
                {d.verified ? (
                  <VerifiedBadge className="self-start" />
                ) : (
                  <RegisteredBadge className="self-start" />
                )}
                {d.speciality && <p className="text-sm text-ink">{d.speciality}</p>}
                {fee(d.fee_paise) && (
                  <p className="text-sm font-semibold text-ink">{fee(d.fee_paise)}</p>
                )}
                <WeekLines week={d.week} />
                {booking && d.bookable === true && (
                  <BookAction>
                    <Link
                      href={`/book/${clinicReference}/${d.reference}`}
                      className="inline-flex min-h-11 items-center justify-center self-start rounded-md bg-brand-blue px-4 font-semibold text-white hover:bg-deep-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none"
                    >
                      {t("book")}
                      <span className="sr-only">: {d.name}</span>
                    </Link>
                  </BookAction>
                )}
              </li>
            ))}
          </ul>
          {typeof places.total === "number" && places.total > places.doctors.length && (
            <p className="mt-2 text-sm text-body">
              {t("more", { count: places.total - places.doctors.length })}
            </p>
          )}
        </>
      )}
    </section>
  );
}

export async function DoctorPlaces({
  places,
  doctorReference,
  booking,
}: {
  places: Extract<DirectoryPlaces, { type: "doctor" }>;
  doctorReference: string;
  /** BP0a: bookingOpen() for this request (flag and database switch). */
  booking: boolean;
}) {
  const t = await getTranslations("directory.places");
  const format = await getFormatter();
  const fee = await feeFormatter();
  const date = (iso: string) =>
    format.dateTime(new Date(`${iso}T00:00:00+05:30`), { dateStyle: "medium" });
  if (places.clinics.length === 0 && !places.online) return null;
  return (
    <section aria-labelledby="doctor-places" className="rounded-lg border border-line bg-panel p-4">
      <h2 id="doctor-places" className="flex items-center gap-2 text-lg font-bold">
        <Clock aria-hidden="true" className="size-5 text-brand-blue" />
        {t("whereTitle")}
      </h2>
      <p className="mt-1 text-sm text-body">{booking ? t("timesNoteOpen") : t("timesNote")}</p>
      <ul className="mt-3 grid gap-3">
        {places.clinics.map((c) => (
          <li key={c.reference} className="flex flex-col gap-1.5 rounded-lg border border-line p-3">
            <p className="flex items-center gap-1.5">
              <Building2 aria-hidden="true" className="size-4 text-muted" />
              <Link
                href={`${DIRECTORY_PATHS.clinic}/${c.reference}`}
                className="font-semibold text-brand-blue underline-offset-4 hover:underline"
              >
                {c.name}
              </Link>
              {c.city && <span className="text-sm text-body">· {c.city}</span>}
            </p>
            {fee(c.fee_paise) && (
              <p className="text-sm font-semibold text-ink">{fee(c.fee_paise)}</p>
            )}
            {c.closure ? (
              <p className="text-sm text-ink">
                {c.closure.ends_on
                  ? t("closedUntil", {
                      from: date(c.closure.starts_on),
                      to: date(c.closure.ends_on),
                    })
                  : t("closedFrom", { from: date(c.closure.starts_on) })}
              </p>
            ) : (
              <WeekLines week={c.week} />
            )}
            {booking && !c.closure && c.bookable === true && (
              <BookAction>
                <Link
                  href={`/book/${c.reference}/${doctorReference}`}
                  className="inline-flex min-h-11 items-center justify-center self-start rounded-md bg-brand-blue px-4 font-semibold text-white hover:bg-deep-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none"
                >
                  {t("book")}
                  <span className="sr-only">: {c.name}</span>
                </Link>
              </BookAction>
            )}
          </li>
        ))}
        {places.online && (
          <li className="flex flex-col gap-1.5 rounded-lg border border-line p-3">
            <p className="flex items-center gap-1.5 font-semibold text-ink">
              <Video aria-hidden="true" className="size-4 text-muted" />
              {t("online")}
            </p>
            {fee(places.online.fee_paise) && (
              <p className="text-sm font-semibold text-ink">{fee(places.online.fee_paise)}</p>
            )}
            <WeekLines week={places.online.week} />
            <p className="text-sm text-body">{t("onlineNote")}</p>
          </li>
        )}
      </ul>
    </section>
  );
}
