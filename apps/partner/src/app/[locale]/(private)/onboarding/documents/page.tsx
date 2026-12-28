import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { docTypesFor, requiredDocTypes, type PartnerType } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { DocumentCards, type DocumentRow } from "@/features/documents/components/document-cards";
import { OnboardingHeader } from "@/features/onboarding/components/onboarding-header";
import { loadApplication } from "@/features/onboarding/load";
import { requirePartnerState } from "@/features/gate/gate";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/onboarding/documents">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "documents" });
  return { title: t("metaTitle") };
}

export default async function DocumentsPage({
  params,
}: PageProps<"/[locale]/onboarding/documents">) {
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
  const gate = await requirePartnerState("onboarding_edit", "/onboarding/documents");
  const loaded = gate.state.application ? await loadApplication(gate.state.application.id) : null;
  if (!loaded) return null;
  const t = await getTranslations("documents");
  const supabase = await createClient();
  const [{ data: docs }, { count }, { data: settings }] = await Promise.all([
    supabase
      .from("partner_documents")
      .select("id, doc_type, review_state, uploaded_at, verified_at")
      .eq("application_id", loaded.app.id)
      .is("deleted_at", null),
    supabase
      .from("partner_documents")
      .select("id", { count: "exact", head: true })
      .eq("application_id", loaded.app.id),
    supabase
      .from("app_settings")
      .select("int_value")
      .eq("key", "partner_max_docs_per_application")
      .maybeSingle(),
  ]);
  const type = loaded.app.partner_type as PartnerType;
  const applicantIsOwner = loaded.view.type_details.applicant_is_owner;
  const open = gate.state.onboarding_open === true;
  return (
    <>
      <OnboardingHeader
        step="documents"
        reason={loaded.app.status === "needs_changes" ? loaded.app.decision_reason : null}
        paused={!open}
      />
      <section className="panel p-4 md:p-6">
        <h2 className="text-xl font-bold text-ink">{t("title")}</h2>
        <p className="mt-1 text-body">{t("help")}</p>
        {!open && <p className="mt-2 text-sm font-semibold text-ink">{t("pausedNote")}</p>}
        <div className="mt-3 md:mt-4">
          <DocumentCards
            applicationId={loaded.app.id}
            docTypes={docTypesFor(type)}
            required={requiredDocTypes(type, applicantIsOwner === false ? false : true)}
            documents={(docs ?? []) as DocumentRow[]}
            notes={loaded.documentNotes}
            disabled={!open}
            totalUsed={count ?? 0}
            totalMax={settings?.int_value ?? 30}
          />
        </div>
      </section>
      <div className="mt-4 flex flex-wrap justify-between gap-3 md:mt-6">
        <Link
          href="/onboarding"
          className="inline-flex min-h-11 items-center rounded-md border border-brand-blue px-4 font-semibold text-brand-blue"
        >
          {t("back")}
        </Link>
        <Link
          href="/onboarding/review"
          className="inline-flex min-h-11 items-center rounded-md bg-brand-blue px-4 font-semibold text-white hover:bg-deep-blue"
        >
          {t("continue")}
        </Link>
      </div>
    </>
  );
}
