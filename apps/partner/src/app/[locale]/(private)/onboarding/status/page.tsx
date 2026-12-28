import type { Metadata } from "next";
import { Suspense } from "react";
import {
  Building2,
  CircleCheck,
  CircleSlash,
  ClipboardCheck,
  Clock,
  Eye,
  FileText,
  Flag,
  Headphones,
  Lightbulb,
  PauseCircle,
  PenLine,
  Send,
  type LucideIcon,
} from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { cn } from "@acurexpress/ui";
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
    <div className="mx-auto max-w-5xl px-4 py-3.5 sm:px-6 sm:py-6">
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
type Known = (typeof KNOWN)[number];

const LEGEND: { status: Known; icon: LucideIcon; tone: string }[] = [
  { status: "submitted", icon: Send, tone: "bg-tint-blue text-deep-blue" },
  { status: "under_review", icon: Eye, tone: "bg-[#e6f7f7] text-[#0b5e5d]" },
  { status: "needs_changes", icon: PenLine, tone: "bg-tint-cream text-warning" },
  { status: "approved", icon: CircleCheck, tone: "bg-tint-green text-green-ink" },
  { status: "rejected", icon: CircleSlash, tone: "bg-[#fdecec] text-[#a1121a]" },
];

type Step = {
  key: string;
  label: string;
  date: string | null;
  state: "done" | "current" | "pending";
  icon: LucideIcon;
};

async function Body() {
  const gate = await requirePartnerState("onboarding_status", "/onboarding/status");
  const app = gate.state.application;
  if (!app) return null;
  const t = await getTranslations("status");
  const tTypes = await getTranslations("partnerTypes");
  const tDocs = await getTranslations("documents");
  const format = await getFormatter();
  const supabase = await createClient();
  const [{ data: decisions }, { data: row }, { data: docs }] = await Promise.all([
    supabase
      .from("partner_decisions")
      .select("id, to_status, created_at")
      .eq("application_id", app.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("partner_applications")
      .select("business_name, created_at")
      .eq("id", app.id)
      .maybeSingle(),
    // P3 (docs/specs/partner-p3-document-verification.md §7): each document's check by HCQ.
    supabase
      .from("partner_documents")
      .select("id, doc_type, review_state, verified_at")
      .eq("application_id", app.id)
      .is("deleted_at", null)
      .in("review_state", ["uploaded", "needs_replacement"])
      .order("doc_type"),
  ]);
  const docLabel = (docType: string) =>
    tDocs.has(`types.${docType}` as never) ? tDocs(`types.${docType}` as never) : docType;
  const support = [
    displayValue(company.partnerSupport.email),
    displayValue(company.partnerSupport.phone),
  ]
    .filter(Boolean)
    .join(" · ");
  const label = (s: string) =>
    (KNOWN as readonly string[]).includes(s) ? t(`states.${s as Known}`) : s;
  const date = (iso: string | null | undefined) =>
    iso ? format.dateTime(new Date(iso), { dateStyle: "medium" }) : null;
  const firstAt = (status: string) =>
    (decisions ?? []).find((d) => d.to_status === status)?.created_at ?? null;
  const lastAt = (status: string) =>
    [...(decisions ?? [])].reverse().find((d) => d.to_status === status)?.created_at ?? null;
  const days = gate.state.review_working_days ?? company.reviewWorkingDays;
  const status = app.status as Known;
  const inReview = status === "submitted" || status === "under_review";
  const decided = ["approved", "rejected", "suspended", "needs_changes"].includes(status);

  const steps: Step[] = [
    {
      key: "started",
      label: t("steps.started"),
      date: date(row?.created_at ?? firstAt("draft")),
      state: "done",
      icon: CircleCheck,
    },
    {
      key: "submitted",
      label: t("steps.submitted"),
      date: date(app.submitted_at ?? lastAt("submitted")),
      state: app.submitted_at ? "done" : "pending",
      icon: Send,
    },
    {
      key: "review",
      label: t("steps.review"),
      date: date(lastAt("under_review")),
      state:
        status === "under_review"
          ? "current"
          : decided || lastAt("under_review")
            ? "done"
            : status === "submitted"
              ? "current"
              : "pending",
      icon: Eye,
    },
    {
      key: "decision",
      label: decided ? label(status) : t("steps.decision"),
      date: decided ? date(app.reviewed_at) : null,
      state: decided ? "done" : "pending",
      icon: Flag,
    },
  ];
  // While waiting, "Submitted" is the last finished step and "Under review" the current one.
  if (status === "submitted") steps[2] = { ...steps[2]!, state: "current" };

  const hero = inReview
    ? { icon: ClipboardCheck, title: t("submittedTitle"), body: t("reviewTime", { days }) }
    : status === "rejected"
      ? {
          icon: CircleSlash,
          title: app.withdrawn ? t("withdrawnTitle") : t("rejectedTitle"),
          body: null,
        }
      : status === "suspended"
        ? { icon: PauseCircle, title: t("suspendedTitle"), body: null }
        : { icon: Clock, title: t("pendingRole"), body: null };
  const HeroIcon = hero.icon;
  const statusTone = LEGEND.find((l) => l.status === status) ?? LEGEND[0]!;

  return (
    <div className="rounded-3xl border border-line bg-panel shadow-[0_8px_30px_rgb(15_27_51/0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-4 sm:px-8">
        <p className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-deep-blue uppercase">
          <ClipboardCheck aria-hidden="true" className="size-4" />
          {t("badge")}
        </p>
        <p className="rounded-full bg-tint-blue-soft px-3 py-1 font-mono text-xs text-body ring-1 ring-line">
          {t("refLabel", { ref: app.id.slice(0, 8).toUpperCase() })}
        </p>
      </div>

      <div className="grid gap-5 p-4 sm:p-8 md:gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-10">
        {/* Left: where the application is. */}
        <div>
          <div className="flex items-start gap-4">
            <span
              aria-hidden="true"
              className="relative inline-flex size-14 shrink-0 items-center justify-center rounded-2xl bg-tint-blue text-brand-blue"
            >
              <HeroIcon className="size-7" />
              {inReview && (
                <span className="absolute -right-1.5 -bottom-1.5 inline-flex size-6 items-center justify-center rounded-full bg-brand-green text-white ring-2 ring-panel">
                  <CircleCheck className="size-4" />
                </span>
              )}
            </span>
            <div className="min-w-0">
              <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-[1.75rem]">
                {hero.title}
              </h1>
              {hero.body && <p className="mt-1 text-body">{hero.body}</p>}
              <p
                className={cn(
                  "mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold",
                  statusTone.tone,
                )}
              >
                <statusTone.icon aria-hidden="true" className="size-4" />
                {label(status)}
              </p>
            </div>
          </div>
          {!app.withdrawn &&
            (status === "rejected" || status === "suspended") &&
            app.decision_reason && (
              <p className="mt-3 rounded-xl bg-tint-cream p-3 text-sm text-ink md:mt-4">
                {t("reason", { reason: app.decision_reason })}
              </p>
            )}

          <h2 className="sr-only">{t("timelineTitle")}</h2>
          <ol className="mt-4 md:mt-6">
            {steps.map((step, index) => {
              const Icon = step.state === "done" ? CircleCheck : step.icon;
              const last = index === steps.length - 1;
              return (
                <li
                  key={step.key}
                  aria-current={step.state === "current" ? "step" : undefined}
                  className="relative flex gap-3.5 pb-3 last:pb-0 md:pb-4"
                >
                  {!last && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "absolute top-9 bottom-0 left-[1.05rem] w-0.5",
                        step.state === "done" ? "bg-brand-green" : "bg-line",
                      )}
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className={cn(
                      "relative inline-flex size-9 shrink-0 items-center justify-center rounded-full",
                      step.state === "done" && "bg-brand-green text-white",
                      step.state === "current" && "bg-brand-blue text-white ring-4 ring-tint-blue",
                      step.state === "pending" && "bg-page text-muted ring-1 ring-line",
                    )}
                  >
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1 pt-1">
                    <p
                      className={cn(
                        "font-semibold",
                        step.state === "pending" ? "text-body" : "text-ink",
                      )}
                    >
                      {step.label}
                      <span
                        className={cn(
                          "ml-2 rounded-full px-2 py-0.5 align-middle text-xs font-semibold",
                          step.state === "done" && "bg-tint-green text-green-ink",
                          step.state === "current" && "bg-tint-blue text-deep-blue",
                          step.state === "pending" && "bg-page text-body ring-1 ring-line",
                        )}
                      >
                        {step.state === "done"
                          ? t("doneStep")
                          : step.state === "current"
                            ? t("currentStep")
                            : t("pendingStep")}
                      </span>
                    </p>
                    {step.date && <p className="text-sm text-body">{step.date}</p>}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Right: what happens next, the application, help. */}
        <div className="flex flex-col gap-4">
          {inReview && (
            <div className="rounded-2xl bg-tint-blue-soft p-4 ring-1 ring-line md:p-5">
              <h2 className="flex items-center gap-2 font-bold text-ink">
                <Lightbulb aria-hidden="true" className="size-5 text-brand-blue" />
                {t("nextTitle")}
              </h2>
              <ul className="mt-3 space-y-2 text-sm text-body">
                {(["next1", "next2", "next3"] as const).map((k) => (
                  <li key={k} className="flex items-start gap-2.5">
                    <CircleCheck
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-brand-green"
                    />
                    {t(k)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {inReview && (docs ?? []).length > 0 && (
            <section
              aria-labelledby="docs-check-title"
              className="rounded-2xl border border-line p-4"
            >
              <h2 id="docs-check-title" className="flex items-center gap-2 font-bold text-ink">
                <FileText aria-hidden="true" className="size-5 text-brand-blue" />
                {tDocs("checkTitle")}
              </h2>
              <ul className="mt-2 divide-y divide-line text-sm">
                {(docs ?? []).map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="text-ink">{docLabel(d.doc_type)}</span>
                    {d.verified_at && d.review_state === "uploaded" ? (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-green-ink">
                        <CircleCheck aria-hidden="true" className="size-4" />
                        {tDocs("verified")}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-body">
                        <Clock aria-hidden="true" className="size-4" />
                        {tDocs("waitingCheck")}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="flex items-center gap-3 rounded-2xl border border-line p-4">
            <span
              aria-hidden="true"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
            >
              <Building2 className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="truncate font-semibold text-ink">{row?.business_name ?? "—"}</p>
              <p className="text-sm text-body">
                {app.partner_type === "shop" ||
                app.partner_type === "clinic" ||
                app.partner_type === "independent_doctor"
                  ? tTypes(app.partner_type)
                  : app.partner_type}
              </p>
            </div>
          </div>

          {status === "rejected" && gate.state.onboarding_open === true && (
            <Link
              href="/onboarding/start"
              className="flex min-h-12 items-center justify-center rounded-xl bg-brand-blue px-4 font-semibold text-white hover:bg-deep-blue"
            >
              {t("startNew")}
            </Link>
          )}

          <p className="flex items-start gap-2 text-sm text-body">
            <Headphones aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-blue" />
            <span>
              {t("contact")} {support}
            </span>
          </p>

          <section
            aria-labelledby="legend-title"
            className="mt-auto border-t border-line pt-3 md:pt-4"
          >
            <h2 id="legend-title" className="text-xs font-bold tracking-wide text-body uppercase">
              {t("statusesLabel")}
            </h2>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {LEGEND.map(({ status: s, icon: Icon, tone }) => (
                <li
                  key={s}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                    tone,
                  )}
                >
                  <Icon aria-hidden="true" className="size-3.5" />
                  {label(s)}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
