import { getTranslations } from "next-intl/server";
import { InlineAlert } from "@acurexpress/ui";
import { loadDoctorReviews } from "@/features/doctor-reviews/data";
import { DoctorReviewsView } from "@/features/doctor-reviews/reviews-view";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";

export const generateMetadata = portalMetadata("doctorReviews");

/** DP4: published reviews of the doctor. A sample workspace has none: reviews are never made up. */
export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/doctor/reviews">) {
  return (
    <PortalPage params={params} expectedType="doctor">
      {async (ws) => {
        const [reviews, t] = await Promise.all([
          ws.sample ? [] : loadDoctorReviews(ws.id),
          getTranslations("portal.doctorReviews"),
        ]);
        return (
          <div className="grid gap-3.5 md:gap-5">
            <PageHeader title={t("title")} description={t("intro")} />
            {reviews ? (
              <DoctorReviewsView workspaceId={ws.id} reviews={reviews} />
            ) : (
              <InlineAlert variant="error">{t("unavailable")}</InlineAlert>
            )}
          </div>
        );
      }}
    </PortalPage>
  );
}
