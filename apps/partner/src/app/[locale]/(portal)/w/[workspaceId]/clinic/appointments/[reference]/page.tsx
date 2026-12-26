import { notFound } from "next/navigation";
import { RealAppointmentDetail } from "@/features/appointments/pages";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";

export const generateMetadata = portalMetadata("clinicAppointments");

/** C7c (docs/specs/clinic-c7c-appointment-detail.md §3, §5): one visit for a clinic member (front desk too). */
export default function Page({
  params,
  searchParams,
}: PageProps<"/[locale]/w/[workspaceId]/clinic/appointments/[reference]">) {
  return (
    <PortalPage frontDeskAllowed params={params} expectedType="clinic">
      {async (ws) => {
        if (ws.sample) notFound();
        const { reference } = await params;
        return (
          <RealAppointmentDetail
            ws={ws}
            side="clinic"
            reference={reference}
            searchParams={searchParams}
          />
        );
      }}
    </PortalPage>
  );
}
