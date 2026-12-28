import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getFlags } from "@acurexpress/core";
import { RegistrationForm } from "@/features/onboarding/components/registration-form";
import { OnboardingHeader } from "@/features/onboarding/components/onboarding-header";
import { loadApplication } from "@/features/onboarding/load";
import { requirePartnerState } from "@/features/gate/gate";
import { MapLocationCard } from "@/features/map-location/components/map-location-card";
import { headers } from "next/headers";
import type { Locale } from "@/i18n/routing";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/onboarding">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "onboarding.page" });
  return { title: t("metaTitle") };
}

export default async function OnboardingPage({ params }: PageProps<"/[locale]/onboarding">) {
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
  const gate = await requirePartnerState("onboarding_edit", "/onboarding");
  const loaded = gate.state.application ? await loadApplication(gate.state.application.id) : null;
  if (!loaded) return null;
  return (
    <>
      <OnboardingHeader
        step="details"
        reason={loaded.app.status === "needs_changes" ? loaded.app.decision_reason : null}
        paused={gate.state.onboarding_open !== true}
      />
      <RegistrationForm
        application={loaded.view}
        notes={loaded.sectionNotes}
        medicineSales={getFlags().medicineSales}
      />
      {/* L2 (docs/specs/listing-l2-partner-pins.md §4.1): shops and clinics place their map pin. */}
      {(loaded.app.partner_type === "shop" || loaded.app.partner_type === "clinic") && (
        <MapLocationCard
          applicationId={loaded.app.id}
          initial={
            loaded.app.location_lat !== null && loaded.app.location_lng !== null
              ? { lat: loaded.app.location_lat, lng: loaded.app.location_lng }
              : null
          }
          confirmed={loaded.app.location_confirmed_at !== null}
          nonce={(await headers()).get("x-nonce") ?? undefined}
        />
      )}
    </>
  );
}
