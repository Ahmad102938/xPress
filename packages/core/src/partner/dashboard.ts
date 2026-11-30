import type { PartnerType } from "./config";

/**
 * Which "Coming next" cards each partner type sees on its dashboard. Product context: clinics
 * manage a linked doctor roster with per-doctor schedules and fees (§ clinic, role table); doctors
 * manage profile, online/offline availability and bookings; shops maintain hours and services and
 * receive assistance requests (§ partner shop workflow). Regulated features follow their flags and
 * are hidden, not greyed out, when off. No counts or figures: none of these features exist yet.
 */
export const PARTNER_DASHBOARD_CARDS = [
  "shopProfile",
  "hours",
  "services",
  "requests",
  "orders",
  "clinicProfile",
  "doctors",
  "schedules",
  "bookings",
  "doctorProfile",
  "availability",
  "appointments",
  "consultations",
  "fees",
  "earnings",
] as const;
export type PartnerDashboardCard = (typeof PARTNER_DASHBOARD_CARDS)[number];

export interface DashboardFlags {
  medicineSales: boolean;
  onlinePrescribing: boolean;
}

export function partnerDashboardCards(
  type: PartnerType,
  flags: DashboardFlags,
): PartnerDashboardCard[] {
  switch (type) {
    case "shop":
      return [
        "shopProfile",
        "hours",
        "services",
        "requests",
        ...(flags.medicineSales ? (["orders"] as const) : []),
        "earnings",
      ];
    case "clinic":
      return ["clinicProfile", "doctors", "schedules", "bookings", "earnings"];
    case "independent_doctor":
      return [
        "doctorProfile",
        "availability",
        "appointments",
        ...(flags.onlinePrescribing ? (["consultations"] as const) : []),
        "fees",
        "earnings",
      ];
  }
}
