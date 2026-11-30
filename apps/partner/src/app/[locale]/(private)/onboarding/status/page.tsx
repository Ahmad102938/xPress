import type { Metadata } from "next";
import { Suspense } from "react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { createClient } from "@acurexpress/db/server";
import { company, displayValue } from "@/config/company";
import { requirePartnerState } from "@/features/gate/gate";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/onboarding/status">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "status" });
  return { title: t("metaTitle") };
}

export default async function StatusPage({ params }: PageProps<"/[locale]/onboarding/status">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <Suspense>
        <Body />
      </Suspense>
    </div>
  );
}

const KNOWN = [
  "draft",
  "submitted",
  "under_review",
  "needs_changes",
  "approved",
  "rejected",
  "suspended",
] as const;

async function Body() {
  const gate = await requirePartnerState("onboarding_status", "/onboarding/status");
  const app = gate.state.application;
  if (!app) return null;
  const t = await getTranslations("status");
  const format = await getFormatter();
  const supabase = await createClient();
  const { data: decisions } = await supabase
    .from("partner_decisions")
    .select("id, to_status, created_at")
    .eq("application_id", app.id)
    .order("created_at", { ascending: true });
  const support = [
    displayValue(company.partnerSupport.email),
    displayValue(company.partnerSupport.phone),
  ]
    .filter(Boolean)
    .join(" · ");
  const label = (s: string) =>
    (KNOWN as readonly string[]).includes(s) ? t(`states.${s as (typeof KNOWN)[number]}`) : s;

  return (
    <div className="panel p-6">
      {(app.status === "submitted" || app.status === "under_review") && (
        <>
          <h1 className="text-2xl font-extrabold text-ink">{t("submittedTitle")}</h1>
          <p className="mt-2 text-body">
            {t("reviewTime", { days: gate.state.review_working_days ?? 7 })}
          </p>
        </>
      )}
      {app.status === "rejected" && (
        <>
          <h1 className="text-2xl font-extrabold text-ink">
            {app.withdrawn ? t("withdrawnTitle") : t("rejectedTitle")}
          </h1>
          {!app.withdrawn && app.decision_reason && (
            <p className="mt-2 text-body">{t("reason", { reason: app.decision_reason })}</p>
          )}
          {gate.state.onboarding_open === true && (
            <Link
              href="/onboarding/start"
              className="mt-4 inline-flex min-h-11 items-center rounded-md bg-brand-blue px-4 font-semibold text-white hover:bg-deep-blue"
            >
              {t("startNew")}
            </Link>
          )}
        </>
      )}
      {app.status === "suspended" && (
        <>
          <h1 className="text-2xl font-extrabold text-ink">{t("suspendedTitle")}</h1>
          {app.decision_reason && (
            <p className="mt-2 text-body">{t("reason", { reason: app.decision_reason })}</p>
          )}
        </>
      )}
      {app.status === "approved" && <p className="text-body">{t("pendingRole")}</p>}

      <h2 className="mt-6 font-bold text-ink">{t("timelineTitle")}</h2>
      <ol className="mt-2 grid gap-2 border-l-2 border-line pl-4">
        {(decisions ?? []).map((d) => (
          <li key={d.id} className="text-sm">
            <span className="font-semibold text-ink">{label(d.to_status)}</span>{" "}
            <span className="text-muted">
              {format.dateTime(new Date(d.created_at), { dateStyle: "medium" })}
            </span>
          </li>
        ))}
      </ol>
      {(app.status === "rejected" || app.status === "suspended") && (
        <p className="mt-6 text-sm text-body">
          {t("contact")} {support}
        </p>
      )}
    </div>
  );
}
