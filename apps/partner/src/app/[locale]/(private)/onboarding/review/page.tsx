import type { Metadata } from "next";
import { Suspense } from "react";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import {
  LEGAL_VERSIONS,
  docTypesFor,
  maskEmail,
  partnerFieldId,
  partnerSubmitIssues,
  requiredDocTypes,
  type PartnerType,
} from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { OnboardingHeader } from "@/features/onboarding/components/onboarding-header";
import { loadApplication } from "@/features/onboarding/load";
import { requirePartnerState } from "@/features/gate/gate";
import { SubmitPanel } from "@/features/review/submit-panel";
import { getPathname, Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";

/** Form labels (onboarding namespace) for the fields partnerSubmitIssues can report. */
const FIELD_LABEL: Record<string, string> = {
  business_name: "business.name",
  description: "business.description",
  pan: "pan.label",
  gstin: "gstin.label",
  address_line1: "address.line1",
  city: "address.city",
  state_code: "address.state",
  pincode: "address.pincode",
  contact_name: "contact.name",
  contact_designation: "contact.designation",
  business_mobile: "contact.mobile",
  business_email: "contact.email",
  applicant_is_owner: "details.ownerQuestion",
};

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/onboarding/review">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "review" });
  return { title: t("metaTitle") };
}

export default async function ReviewPage({ params }: PageProps<"/[locale]/onboarding/review">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <div className="mx-auto max-w-5xl px-4 py-5 md:py-8">
      <Suspense>
        <Body />
      </Suspense>
    </div>
  );
}

async function Body() {
  const gate = await requirePartnerState("onboarding_edit", "/onboarding/review");
  const loaded = gate.state.application ? await loadApplication(gate.state.application.id) : null;
  if (!loaded) return null;
  const t = await getTranslations("review");
  const tOnb = await getTranslations("onboarding");
  const tDocs = await getTranslations("documents.types");
  const tStates = await getTranslations("states");
  const a = loaded.view;
  const supabase = await createClient();
  const { data: docs } = await supabase
    .from("partner_documents")
    .select("doc_type, review_state")
    .eq("application_id", a.id)
    .is("deleted_at", null);
  const uploaded = new Set(
    (docs ?? []).filter((d) => d.review_state === "uploaded").map((d) => d.doc_type),
  );
  const type = a.partner_type as PartnerType;
  // Exact fields to fix before submit (mirrors the database check; the database still decides).
  const locale = await getLocale();
  const formPath = getPathname({ href: "/onboarding", locale });
  const fieldLabel = (field: string) => {
    const key = FIELD_LABEL[field] ?? `details.${field}`;
    return tOnb.has(key as Parameters<typeof tOnb>[0])
      ? tOnb(key as Parameters<typeof tOnb>[0])
      : field;
  };
  const issueLinks = partnerSubmitIssues(
    { ...a, partner_type: type, type_details: a.type_details },
    { today: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()) },
  ).map((issue) => ({
    section: issue.section,
    href: `${formPath}#${partnerFieldId(issue.section, issue.field)}`,
    message:
      issue.kind === "too_short"
        ? t("issues.tooShort", {
            field: fieldLabel(issue.field),
            min: issue.min ?? 0,
            have: issue.have ?? 0,
          })
        : issue.kind === "expired"
          ? t("issues.expired", { field: fieldLabel(issue.field) })
          : t("issues.missing", { field: fieldLabel(issue.field) }),
  }));
  // L2 §8: shops and clinics need a map pin before submitting (the database checks again).
  if (
    (a.partner_type === "shop" || a.partner_type === "clinic") &&
    (a.location_lat ?? null) === null
  )
    issueLinks.push({
      section: "address",
      href: `${formPath}#map-location`,
      message: t("issues.location"),
    });
  const required = new Set(
    requiredDocTypes(type, a.type_details.applicant_is_owner === false ? false : true),
  );
  const v = (x: string | null | undefined) => (x && x.trim() ? x : t("notProvided"));
  const email = gate.user.email_confirmed_at ? gate.user.email : undefined;

  const rows: Array<{ section: string; title: string; items: Array<[string, string]> }> = [
    {
      section: "business",
      title: tOnb("business.title"),
      items: [
        [tOnb("business.name"), v(a.business_name)],
        [tOnb("business.website"), v(a.website)],
        [tOnb("business.description"), v(a.description)],
      ],
    },
    {
      section: "pan",
      title: tOnb("pan.title"),
      items: [[tOnb("pan.label"), a.pan_last4 ? `XXXXXX${a.pan_last4}` : t("notProvided")]],
    },
    {
      section: "gstin",
      title: tOnb("gstin.title"),
      items: [[tOnb("gstin.label"), a.gstin_last4 ? `…${a.gstin_last4}` : t("notProvided")]],
    },
    {
      section: "address",
      title: tOnb("address.title"),
      items: [
        [tOnb("address.line1"), v(a.address_line1)],
        [tOnb("address.city"), v(a.city)],
        [
          tOnb("address.state"),
          a.state_code ? tStates(a.state_code as Parameters<typeof tStates>[0]) : t("notProvided"),
        ],
        [tOnb("address.pincode"), v(a.pincode)],
        ...((a.partner_type === "shop" || a.partner_type === "clinic"
          ? [
              [
                t("mapPin"),
                (a.location_lat ?? null) !== null ? t("mapPinPlaced") : t("notProvided"),
              ],
            ]
          : []) as Array<[string, string]>),
      ],
    },
    {
      section: "contact",
      title: tOnb("contact.title"),
      items: [
        [tOnb("contact.name"), v(a.contact_name)],
        [tOnb("contact.mobile"), v(a.business_mobile)],
        [tOnb("contact.email"), v(a.business_email)],
      ],
    },
  ];

  return (
    <>
      <OnboardingHeader
        step="review"
        reason={loaded.app.status === "needs_changes" ? loaded.app.decision_reason : null}
        paused={gate.state.onboarding_open !== true}
      />
      <h2 className="text-xl font-bold text-ink">{t("title")}</h2>
      <div className="mt-3 grid gap-4 md:mt-4">
        {rows.map((row) => (
          <section key={row.section} className="panel p-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-ink">{row.title}</h3>
              <Link
                href="/onboarding"
                className="inline-flex min-h-11 items-center font-semibold text-brand-blue"
              >
                {t("edit")}
              </Link>
            </div>
            <dl className="mt-2 grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm break-words sm:grid-cols-[12rem_1fr] sm:gap-2 sm:text-base">
              {row.items.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-sm text-muted">{label}</dt>
                  <dd className="text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <section className="panel p-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-ink">{t("documentsTitle")}</h3>
            <Link
              href="/onboarding/documents"
              className="inline-flex min-h-11 items-center font-semibold text-brand-blue"
            >
              {t("edit")}
            </Link>
          </div>
          <ul className="mt-2 grid gap-1">
            {docTypesFor(type)
              .filter((key) => required.has(key) || uploaded.has(key))
              .map((key) => (
                <li key={key} className="flex justify-between gap-2 text-sm">
                  <span className="text-ink">{tDocs(key)}</span>
                  <span
                    className={uploaded.has(key) ? "text-green-ink" : "font-semibold text-error"}
                  >
                    {uploaded.has(key) ? "✓" : t("missingDoc")}
                  </span>
                </li>
              ))}
          </ul>
        </section>
      </div>
      <SubmitPanel
        applicationId={a.id}
        businessName={a.business_name}
        agreementVersion={LEGAL_VERSIONS.partner_agreement}
        listingVersion={LEGAL_VERSIONS.partner_listing}
        recentSignIn={gate.state.recent_sign_in === true}
        maskedEmail={email ? maskEmail(email) : null}
        disabled={gate.state.onboarding_open !== true}
        issues={issueLinks}
      />
    </>
  );
}
