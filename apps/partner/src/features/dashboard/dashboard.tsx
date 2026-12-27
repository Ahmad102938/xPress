import type { Workspace } from "@/portal/types";
import { PartnerDashboard } from "./doctor-dashboard";

/**
 * A real clinic's dashboard. UI-R2 (docs/specs/partner-ui-r2-clinic.md §6): the doctor dashboard's layout and
 * parts with the clinic's facts, a quick overview whose cards link on to each page.
 */
export function RealClinicDashboard({ ws }: { ws: Workspace }) {
  return <PartnerDashboard ws={ws} side="clinic" />;
}
