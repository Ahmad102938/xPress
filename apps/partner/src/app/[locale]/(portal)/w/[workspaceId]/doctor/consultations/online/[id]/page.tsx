import { getFormatter, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { getFlags, uuidSchema } from "@acurexpress/core";
import { InlineAlert } from "@acurexpress/ui";
import { ConsultationRoom } from "@/features/consultation/consultation-room";
import { loadDoctorConsultation } from "@/features/consultation/data";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { headerGap, PageHeader } from "@/features/portal-shell/ui/page-header";
import { workspaceHref } from "@/portal/nav";

export const generateMetadata = portalMetadata("doctorConsultations");

/** VID1 (docs/specs/consult-video-livekit.md §8): one online consultation, the doctor's side. */
export default function Page({
  params,
}: PageProps<"/[locale]/w/[workspaceId]/doctor/consultations/online/[id]">) {
  return (
    <PortalPage params={params} expectedType="doctor">
      {async (ws) => {
        const { id } = await params;
        if (ws.sample || !getFlags().onlineConsultation || !uuidSchema.safeParse(id).success)
          notFound();
        const [state, t, format] = await Promise.all([
          loadDoctorConsultation(id),
          getTranslations("portal.consultation"),
          getFormatter(),
        ]);
        if (state === "not_found") notFound();
        if (!state) return <InlineAlert variant="error">{t("loadError")}</InlineAlert>;
        const when = format.dateTime(new Date(state.startsAt), {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "Asia/Kolkata",
        });
        return (
          <>
            <PageHeader
              className={headerGap}
              title={t("with", { name: state.patientName })}
              description={[when, state.reference].join(" · ")}
            />
            <div className="max-w-4xl">
              <ConsultationRoom
                initial={state}
                backHref={workspaceHref(ws.id, "doctor/consultations")}
              />
            </div>
          </>
        );
      }}
    </PortalPage>
  );
}
