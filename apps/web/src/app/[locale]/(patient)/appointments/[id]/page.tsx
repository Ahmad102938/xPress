import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { uuidSchema } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { AppointmentDetail } from "@/features/appointments/appointment-detail";
import { loadAppointmentDetail } from "@/features/appointments/data";
import { loadReviews } from "@/features/reviews/data";
import { requirePatient } from "@/features/auth/server/require-patient";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/appointments/[id]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "appointments" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

/**
 * One appointment (docs/specs/signed-in-home.md item 55; PA1, docs/specs/patient-appointment-detail.md §5.3). Sign-in is
 * checked FIRST, so a signed-out visitor goes to sign-in (with `next=/appointments`, never the id). Then the id must
 * be a UUID, and the visit is read with the user's own session (`my_appointment_detail`, the list's access rule).
 * A missing visit and someone else's give the same not-found page, never a 403. Under cacheComponents the check runs
 * after streaming starts, so the HTTP status is 200 (known gap, docs/AUTH.md).
 */
async function AppointmentContent({
  params,
}: {
  params: PageProps<"/[locale]/appointments/[id]">["params"];
}) {
  const { id, locale } = await params;
  await requirePatient(`/appointments/${id}`);
  if (!uuidSchema.safeParse(id).success) notFound();
  const supabase = await createClient();
  const [detail, reviews] = await Promise.all([
    loadAppointmentDetail(supabase, id),
    loadReviews(supabase, id),
  ]);
  if (detail === "not_found") notFound();
  if (!detail) return <DetailUnavailable id={id} locale={locale as Locale} />;
  return <AppointmentDetail d={detail} review={reviews[0] ?? null} locale={locale as Locale} />;
}

/** PA1 §5.3: the read failed; nothing raw reaches the page. */
async function DetailUnavailable({ id, locale }: { id: string; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "appointments" });
  return (
    <div className="mx-auto max-w-3xl px-4 py-5 md:py-8">
      <div className="panel grid gap-3 border border-line p-4 md:p-5">
        <p role="alert" className="font-semibold text-ink">
          {t("detail.unavailable")}
        </p>
        <div className="flex flex-wrap gap-3">
          <Link
            href={`/appointments/${id}`}
            className="inline-flex min-h-11 items-center rounded-lg bg-brand-blue px-4 text-sm font-semibold text-white focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            {t("detail.retry")}
          </Link>
          <Link
            href="/appointments"
            className="inline-flex min-h-11 items-center rounded-md px-2 text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
          >
            {t("back")}
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Fully per-request, like the rest of (patient), so the CSP nonce reaches every script (R2). */
export const instant = false;

export default async function AppointmentPage({
  params,
}: PageProps<"/[locale]/appointments/[id]">) {
  await connection();
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <Suspense
      fallback={<div className="mx-auto min-h-48 max-w-7xl px-4 py-5 md:py-8" aria-busy="true" />}
    >
      <AppointmentContent params={params} />
    </Suspense>
  );
}
