import Link from "next/link";
import { BadgeCheck, CircleAlert, UserRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { PARTNER_TYPE_SLUGS } from "@acurexpress/core";
import { cn } from "@acurexpress/ui";
import { formatDateTime } from "@/lib/age";
import { card } from "@/lib/ui";
import type { ApplicantAccount } from "../schema";
import { ReviewStatusLabel } from "./review-status";

function Verified({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  const Icon = ok ? BadgeCheck : CircleAlert;
  return (
    <span
      className={cn(
        "ml-2 inline-flex items-center gap-1 text-xs font-semibold",
        ok ? "text-green-ink" : "text-warning",
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {ok ? yes : no}
    </span>
  );
}

/**
 * The account behind the application (spec §8.5a): contact details with verification, sign-in
 * methods, consents, the applicant's own journey on this application, and their other applications.
 * Never the user id or anything from the patient side.
 */
export async function ApplicantCard({ applicant }: { applicant: ApplicantAccount | null }) {
  const t = await getTranslations("review");
  const tAudit = await getTranslations("audit");
  const tTypes = await getTranslations("partnerTypes");
  if (!applicant) {
    return (
      <section className={cn(card, "p-4 sm:p-6")}>
        <h2 className="text-lg font-bold">{t("applicant.title")}</h2>
        <p role="status" className="mt-2 text-sm text-body">
          {t("applicant.unavailable")}
        </p>
      </section>
    );
  }
  const a = applicant.account;
  const label = (path: string, fallback: string) =>
    t.has(path as never) ? t(path as never) : fallback;
  const actionLabel = (action: string) =>
    tAudit.has(`actions.${action}` as never) ? tAudit(`actions.${action}` as never) : action;
  const detailOf = (metadata: Record<string, unknown>) => {
    const fields = metadata.fields;
    if (Array.isArray(fields) && fields.length > 0) {
      return t("applicant.fieldsChanged", {
        fields: fields
          .map((f) =>
            label(`detail.fields.${String(f)}`, label(`typeDetails.${String(f)}`, String(f))),
          )
          .join(", "),
      });
    }
    if (typeof metadata.doc_type === "string")
      return label(`docTypes.${metadata.doc_type}`, metadata.doc_type);
    if (typeof metadata.to === "string") return label(`status.${metadata.to}`, metadata.to);
    return null;
  };

  return (
    <section aria-labelledby="applicant-title" className={cn(card, "p-4 sm:p-6")}>
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
        >
          <UserRound className="size-5" />
        </span>
        <div>
          <h2 id="applicant-title" className="text-lg font-bold">
            {t("applicant.title")}
          </h2>
          <p className="text-sm text-body">{t("applicant.subtitle")}</p>
        </div>
      </div>

      <dl className="mt-3.5 grid gap-x-6 gap-y-4 sm:grid-cols-2 md:mt-5 xl:grid-cols-3">
        <div>
          <dt className="text-xs font-semibold text-body">{t("applicant.name")}</dt>
          <dd className="mt-0.5 text-ink">{a.full_name ?? t("applicant.none")}</dd>
        </div>
        <div className="min-w-0 sm:col-span-2">
          <dt className="text-xs font-semibold text-body">{t("applicant.email")}</dt>
          <dd className="mt-0.5 break-words text-ink">
            {a.email ?? t("applicant.none")}
            {a.email && (
              <Verified
                ok={a.email_verified}
                yes={t("applicant.verified")}
                no={t("applicant.notVerified")}
              />
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-body">{t("applicant.phone")}</dt>
          <dd className="mt-0.5 text-ink">
            {a.phone ?? t("applicant.none")}
            {a.phone && (
              <Verified
                ok={a.phone_verified}
                yes={t("applicant.verified")}
                no={t("applicant.notVerified")}
              />
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-body">{t("applicant.methods")}</dt>
          <dd className="mt-0.5 text-ink">
            {a.sign_in_methods.length === 0
              ? t("applicant.none")
              : a.sign_in_methods.map((m) => label(`applicant.methodNames.${m}`, m)).join(", ")}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-body">{t("applicant.created")}</dt>
          <dd className="mt-0.5 text-ink">
            {a.account_created_at ? formatDateTime(a.account_created_at) : t("applicant.none")}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-body">{t("applicant.lastSignIn")}</dt>
          <dd className="mt-0.5 text-ink">
            {a.last_sign_in_at ? formatDateTime(a.last_sign_in_at) : t("applicant.never")}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-body">{t("applicant.language")}</dt>
          <dd className="mt-0.5 text-ink">
            {a.preferred_language
              ? label(`applicant.languages.${a.preferred_language}`, a.preferred_language)
              : t("applicant.none")}
          </dd>
        </div>
      </dl>

      <h3 className="mt-4 text-sm font-bold text-ink md:mt-6">{t("applicant.consentsTitle")}</h3>
      {applicant.consents.length === 0 ? (
        <p className="mt-1 text-sm text-body">{t("applicant.consentsEmpty")}</p>
      ) : (
        <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
          {applicant.consents.map((c) => (
            <li
              key={c.consent_type}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-3 text-sm"
            >
              <p className="font-semibold text-ink">
                {label(`applicant.consentNames.${c.consent_type}`, c.consent_type)}
              </p>
              <p className="text-body">
                {t("applicant.consentLine", {
                  version: c.document_version,
                  state: c.granted ? t("applicant.given") : t("applicant.withdrawn"),
                  date: formatDateTime(c.recorded_at),
                })}
              </p>
            </li>
          ))}
        </ul>
      )}

      <h3 className="mt-4 text-sm font-bold text-ink md:mt-6">{t("applicant.journeyTitle")}</h3>
      <p className="text-xs text-body">{t("applicant.journeyHint")}</p>
      {applicant.journey.length === 0 ? (
        <p className="mt-1 text-sm text-body">{t("applicant.journeyEmpty")}</p>
      ) : (
        <ol className="mt-3 space-y-3 border-l-2 border-line pl-4">
          {applicant.journey.map((step, index) => {
            const detail = detailOf(step.metadata);
            return (
              <li key={`${step.created_at}-${index}`} className="text-sm">
                <p className="font-semibold text-ink">{actionLabel(step.action)}</p>
                <p className="text-body">
                  {formatDateTime(step.created_at)}
                  {detail ? ` · ${detail}` : ""}
                </p>
              </li>
            );
          })}
        </ol>
      )}

      <h3 className="mt-4 text-sm font-bold text-ink md:mt-6">{t("applicant.otherTitle")}</h3>
      {applicant.other_applications.length === 0 ? (
        <p className="mt-1 text-sm text-body">{t("applicant.otherEmpty")}</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {applicant.other_applications.map((o) => {
            const slug = PARTNER_TYPE_SLUGS[o.partner_type];
            return (
              <li key={o.id} className="flex flex-wrap items-center gap-2 text-sm">
                <Link
                  href={`/queues/${slug}/${o.id}`}
                  className="font-semibold text-brand-blue hover:underline"
                >
                  {tTypes(slug)}
                </Link>
                <ReviewStatusLabel status={o.status} />
                {o.submitted_at && (
                  <span className="text-body">{formatDateTime(o.submitted_at)}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
