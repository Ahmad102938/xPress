import type { PartnerPortalData } from "./types";

/**
 * Production data until Seed 2: honest empty results. No numbers, no lists, no fake counts.
 * Module pages render their header and the "available soon" empty state.
 */
const none = () => Promise.resolve({ available: false as const });

export const emptyData: PartnerPortalData = {
  getShellSummary: () =>
    Promise.resolve({
      counts: { newRequests: 0, pendingDoctors: 0, consultationsToday: 0, appointmentUpdates: 0 },
      unreadNotifications: 0,
      listing: null,
    }),
  getDashboard: none,
  getProfile: none,
  getHours: none,
  getServices: none,
  getRequests: none,
  getRequest: none,
  getRoster: none,
  getSchedule: none,
  getAppointments: none,
  getAvailability: none,
  getConsultations: none,
  getFees: none,
  getLinkedClinics: none,
  getEarnings: none,
  getStatement: none,
  getDocuments: none,
  getNotifications: none,
  getSettings: none,
};
