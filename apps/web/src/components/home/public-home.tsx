import { getTranslations } from "next-intl/server";
import { CategoryStrip } from "@/components/home/category-strip";
import { ClinicsRow } from "@/components/home/clinics-row";
import { DoctorsRow } from "@/components/home/doctors-row";
import { Faq } from "@/components/home/faq";
import { HeroCarousel } from "@/components/home/hero/hero-carousel";
import { HowItWorks } from "@/components/home/how-it-works";
import { PatientStories } from "@/components/home/patient-stories";
import { AiPromo, ConsultPromo } from "@/components/home/promo-bands";
import { QuickActions } from "@/components/home/quick-actions";
import { ShopMapTeaser } from "@/components/home/shop-map-teaser";
import { ServicePromises } from "@/components/home/service-promises";
import { SpecialityGrid } from "@/components/home/speciality-grid";
import { TrustStrip } from "@/components/home/trust-strip";
import { WhyTrust } from "@/components/home/why-trust";
import { HomeOffers } from "@/features/offers/home-offers";
import { getFlags } from "@acurexpress/core";

/**
 * The signed-out Home body (docs/specs/signed-in-home.md item 54). Rendered by the public "/" page
 * (prerendered, cacheable, no user data) and by the signed-in home when a session turns out to be
 * invalid. Discovery page, not a product grid. All data is typed mock data (src/lib/mock).
 * TODO(db): swap mocks for public views once doctor/clinic/shop tables exist.
 */
export async function PublicHome() {
  const t = await getTranslations("metadata");
  const flags = getFlags();

  return (
    <>
      <h1 className="sr-only">{t("title")}</h1>
      <CategoryStrip flags={flags} />
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 pt-3 pb-4 md:gap-5 md:pb-6">
        {/* Hero and store claims stay together so both fit above the fold at 1280x720
            (tighter on short windows: the header has a menu row from md up). */}
        <div className="flex flex-col gap-2 md:gap-3 md:[@media(max-height:760px)]:gap-2">
          <HeroCarousel flags={flags} />
          <ServicePromises />
        </div>
        <QuickActions flags={flags} />
        <TrustStrip />
        <SpecialityGrid />
        {flags.offers && flags.clinicBooking && <HomeOffers className="panel p-3 md:p-4" />}
        <DoctorsRow />
        <ConsultPromo flags={flags} />
        <ClinicsRow />
        {flags.shopNetwork && <ShopMapTeaser />}
        <HowItWorks />
        {flags.aiConsultant && <AiPromo />}
        <WhyTrust />
        <PatientStories />
        <Faq />
      </div>
    </>
  );
}
