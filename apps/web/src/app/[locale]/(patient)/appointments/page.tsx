import type { Metadata } from "next";
import { Suspense } from "react";
import { CalendarCheck } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getFlags } from "@acurexpress/core";
import { Button, cn } from "@acurexpress/ui";
import { createClient } from "@acurexpress/db/server";
import { AppointmentList } from "@/features/appointments/appointment-list";
import { loadAppointments, loadPatientNotices } from "@/features/appointments/data";
import { PatientNotices } from "@/features/appointments/notices";
import { loadReviews, reviewSummaries } from "@/features/reviews/data";
import { ConsultationSection } from "@/features/consultation/consultation-section";
import { loadConsultations } from "@/features/consultation/data";
import { requirePatient } from "@/features/auth/server/require-patient";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { PrivatePage } from "../page-header";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/appointments">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "appointments" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export const APPOINTMENT_TABS = ["upcoming", "past", "cancelled"] as const;
export type AppointmentTab = (typeof APPOINTMENT_TABS)[number];

/** A closed set: anything else is "upcoming". */
export function parseTab(value: unknown): AppointmentTab {
  return typeof value === "string" && (APPOINTMENT_TABS as readonly string[]).includes(value)
    ? (value as AppointmentTab)
    : "upcoming";
}

const EMPTY_KEY = {
  upcoming: "emptyUpcoming",
  past: "emptyPast",
  cancelled: "emptyCancelled",
} as const;

/** C7a: real appointments per tab (always shown, whatever the booking flag); an honest empty state otherwise. */
async function AppointmentsContent({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: PageProps<"/[locale]/appointments">["searchParams"];
}) {
  await requirePatient("/appointments");
  const t = await getTranslations("appointments");
  const tab = parseTab((await searchParams).tab);
  const supabase = await createClient();
  const [items, notices, reviews, online] = await Promise.all([
    loadAppointments(supabase, tab),
    loadPatientNotices(supabase),
    tab === "past" ? loadReviews(supabase) : [],
    getFlags().onlineConsultation ? loadConsultations(supabase) : [],
  ]);
  return (
    <>
      <PatientNotices items={notices} />
      <ConsultationSection items={online} locale={locale} />
      <nav aria-label={t("tabsLabel")}>
        <ul className="flex gap-2 border-b border-line">
          {APPOINTMENT_TABS.map((value) => (
            <li key={value}>
              <Link
                href={{ pathname: "/appointments", query: { tab: value } }}
                aria-current={tab === value ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center border-b-2 px-3 text-[15px] font-semibold md:text-base",
                  tab === value
                    ? "border-brand-blue text-brand-blue"
                    : "border-transparent text-body hover:text-ink",
                )}
              >
                {t(`tabs.${value}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {items === null && (
        <p role="alert" className="panel border border-line p-4 text-body">
          {t("loadError")}
        </p>
      )}
      {items && items.length > 0 && (
        <AppointmentList items={items} tab={tab} reviews={reviewSummaries(reviews)} />
      )}
      {items && items.length === 0 && (
        <div className="panel flex flex-col items-center gap-2.5 border border-line p-5 text-center md:gap-3 md:p-8">
          <span
            aria-hidden="true"
            className="flex size-12 items-center justify-center rounded-xl bg-tint-blue text-brand-blue md:size-16 md:rounded-2xl"
          >
            <CalendarCheck className="size-6 md:size-8" />
          </span>
          <p className="text-body">{t(EMPTY_KEY[tab])}</p>
          <Button asChild>
            <Link href="/doctors">{t("findDoctor")}</Link>
          </Button>
        </div>
      )}
    </>
  );
}

export default async function AppointmentsPage({
  params,
  searchParams,
}: PageProps<"/[locale]/appointments">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("appointments");
  return (
    <PrivatePage title={t("title")}>
      <Suspense fallback={<div className="panel min-h-48 border border-line" aria-busy="true" />}>
        <AppointmentsContent locale={locale as Locale} searchParams={searchParams} />
      </Suspense>
    </PrivatePage>
  );
}
