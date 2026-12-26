import {
  Building2,
  Clock,
  FileText,
  Mail,
  MapPin,
  Phone,
  Stethoscope,
  Pill,
  UserRound,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { formatDateTime, waitingAge } from "@/lib/age";
import { card } from "@/lib/ui";
import type { ApplicantAccount, ApplicationDetail } from "../schema";
import { ReviewStatusLabel } from "./review-status";

const TYPE_ICONS = { shop: Pill, clinic: Building2, independent_doctor: Stethoscope } as const;

function Fact({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof Clock;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex min-w-0 items-start gap-2.5">
      <span
        aria-hidden="true"
        className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-tint-blue-soft text-brand-blue"
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-semibold text-body">{label}</p>
        <p className="truncate text-sm font-semibold text-ink">{children}</p>
      </div>
    </li>
  );
}

/**
 * Page header (spec §9.2): who, what state, how long it has waited, and the facts a reviewer checks
 * first, so the decision panel can be used without scrolling.
 */
export async function ApplicationHeader({
  detail,
  applicant,
  typeLabel,
  logo,
}: {
  detail: ApplicationDetail;
  applicant: ApplicantAccount | null;
  typeLabel: string;
  /** The partner's approved logo tile, when it has one (approved shops); else the type icon. */
  logo?: React.ReactNode;
}) {
  const t = await getTranslations("review");
  const tAge = await getTranslations("age");
  const a = detail.application;
  const TypeIcon = TYPE_ICONS[a.partner_type];
  const age = waitingAge(a.submitted_at);
  const open = a.status === "submitted" || a.status === "under_review";
  const uploaded = detail.documents.length;
  const missing = detail.missing_documents.filter(
    (key) => key.startsWith("doc:") || key.startsWith("replace:"),
  ).length;
  const place = [a.city, a.state_code].filter(Boolean).join(", ") || t("detail.notProvided");

  return (
    <header className={cn(card, "overflow-hidden")}>
      <div className="flex flex-wrap items-start gap-4 border-b border-line bg-gradient-to-r from-tint-blue-soft to-panel p-5 sm:p-6">
        {logo ?? (
          <span
            aria-hidden="true"
            className="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-blue text-white shadow-sm"
          >
            <TypeIcon className="size-6" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold tracking-wide text-body uppercase">{typeLabel}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-[28px]">
              {a.business_name ?? "—"}
            </h1>
            <ReviewStatusLabel status={a.status} className="text-sm" />
          </div>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-body">
            <span>{t("detail.round", { round: a.review_round })}</span>
            {open && age && (
              <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                <Clock aria-hidden="true" className="size-4 text-body" />
                {t("detail.waitingFor", { age: tAge(age.unit, { count: age.count }) })}
              </span>
            )}
            {detail.picked_up_by_name && (
              <span className="inline-flex items-center gap-1.5">
                <UserRound aria-hidden="true" className="size-4" />
                {t("detail.pickedUpBy", { name: detail.picked_up_by_name })}
              </span>
            )}
            <span className="font-mono text-xs">
              {t("detail.shortId", { id: a.id.slice(0, 8) })}
            </span>
          </p>
        </div>
      </div>
      <ul className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6 xl:grid-cols-4">
        <Fact icon={MapPin} label={t("detail.facts.location")}>
          {place}
        </Fact>
        <Fact icon={Phone} label={t("detail.facts.contact")}>
          {[a.contact_name, a.business_mobile].filter(Boolean).join(" · ") ||
            t("detail.notProvided")}
        </Fact>
        <Fact icon={Mail} label={t("detail.facts.account")}>
          {applicant?.account.email ?? t("detail.notProvided")}
          {applicant?.account.email && !applicant.account.email_verified
            ? ` (${t("applicant.notVerified")})`
            : ""}
        </Fact>
        <Fact icon={FileText} label={t("detail.facts.documents")}>
          {missing > 0
            ? t("detail.facts.documentsMissing", { uploaded, missing })
            : t("detail.facts.documentsAll", { uploaded })}
        </Fact>
      </ul>
      {a.submitted_at && (
        <p className="border-t border-line px-5 py-3 text-xs text-body sm:px-6">
          {t("detail.submitted", { date: formatDateTime(a.submitted_at) })}
        </p>
      )}
    </header>
  );
}
