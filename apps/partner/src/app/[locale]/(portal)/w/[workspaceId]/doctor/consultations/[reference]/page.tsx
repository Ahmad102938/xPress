import { notFound } from "next/navigation";
import { RealAppointmentDetail } from "@/features/appointments/pages";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";

export const generateMetadata = portalMetadata("doctorConsultations");

/** C7c (docs/specs/clinic-c7c-appointment-detail.md §3, §5): one visit for the doctor. */
export default function Page({
  params,
  searchParams,
}: PageProps<"/[locale]/w/[workspaceId]/doctor/consultations/[reference]">) {
  return (
    <PortalPage params={params} expectedType="doctor">
      {async (ws) => {
        if (ws.sample) notFound();
        const { reference } = await params;
        return (
          <RealAppointmentDetail
            ws={ws}
            side="doctor"
            reference={reference}
            searchParams={searchParams}
          />
        );
      }}
    </PortalPage>
  );
}
