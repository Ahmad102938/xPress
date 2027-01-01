import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { getFlags, uuidSchema } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { requirePatient } from "@/features/auth/server/require-patient";
import { ConsultationRoom } from "@/features/consultation/consultation-room";
import { loadConsultation } from "@/features/consultation/data";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { PrivatePage } from "../../page-header";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/consultations/[id]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "consultation" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

/**
 * VID1 (docs/specs/consult-video-livekit.md §8): one online consultation. Sign-in first (back to /appointments, so the id
 * never travels in `next`), then the patient's own session reads it; a missing one and someone else's look the same.
 */
async function Content({
  params,
}: {
  params: PageProps<"/[locale]/consultations/[id]">["params"];
}) {
  const { id, locale: raw } = await params;
  const locale = raw as Locale;
  await requirePatient("/appointments");
  if (!getFlags().onlineConsultation || !uuidSchema.safeParse(id).success) notFound();
  const state = await loadConsultation(await createClient(), id);
  if (state === "not_found") notFound();
  const t = await getTranslations({ locale, namespace: "consultation" });
  const format = await getFormatter({ locale });
  if (!state)
    return (
      <PrivatePage title={t("title")}>
        <p role="alert" className="panel border border-line p-4 text-body">
          {t("errors.unavailable")}
        </p>
      </PrivatePage>
    );
  const when = format.dateTime(new Date(state.startsAt), {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
  return (
    <PrivatePage
      title={t("with", { doctor: state.doctor.name })}
      intro={[when, t("forPatient", { name: state.patientName }), state.reference].join(" · ")}
    >
      <div className="grid w-full max-w-4xl gap-4">
        <Link
          href="/appointments"
          className="inline-flex min-h-11 items-center justify-self-start text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
        >
          {t("back")}
        </Link>
        <ConsultationRoom initial={state} />
      </div>
    </PrivatePage>
  );
}

/** Fully per-request, like the rest of (patient), so the CSP nonce reaches every script. */
export const instant = false;

export default async function ConsultationPage({
  params,
}: PageProps<"/[locale]/consultations/[id]">) {
  await connection();
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <Suspense
      fallback={<div className="mx-auto min-h-48 max-w-7xl px-4 py-5 md:py-8" aria-busy="true" />}
    >
      <Content params={params} />
    </Suspense>
  );
}
