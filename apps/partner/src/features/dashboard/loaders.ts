import "server-only";
import { cache } from "react";
import {
  loadAppointmentList,
  loadClinicStatements,
  loadDoctorWeeks,
  loadOffersUnmarked,
  loadWorkspaceNotices,
} from "@/features/appointments/data";
import {
  loadClinicHours,
  loadClinicProfile,
  loadClinicTeam,
  loadOwnerTransfer,
} from "@/features/clinic-team/data";
import { loadLinks } from "@/features/links/data";
import { loadClinicTimings, loadDoctorTimings } from "@/features/timings/data";
import { loadDoctorProfile } from "@/features/doctor-profile/data";
import { myListingStatus } from "@/portal/listing-status";
import {
  settle,
  summariseClinics,
  summariseDoctors,
  summariseVisits,
  type DoctorsSummary,
  type Settled,
  type TodaySummary,
} from "./summary";

/**
 * D1 (docs/specs/clinic-d1-dashboard.md §4): each read once per request (React `cache`), shared by the cards that
 * need it. Every read is settled so one failure only affects its own card (§10.4).
 */
/** The Upcoming view (today and the next 6 days), read once and shared by every card. */
export const upcoming = cache((ws: string) =>
  settle(() => loadAppointmentList(ws, "upcoming", null)),
);
/** D2 redesign: the last 30 days (comparisons, fees) and cancellations (shown in the schedule). Best-effort. */
export const past = cache((ws: string) => settle(() => loadAppointmentList(ws, "past", null)));
export const cancelled = cache((ws: string) =>
  settle(() => loadAppointmentList(ws, "cancelled", null)),
);

export const visits = cache(async (ws: string): Promise<Settled<TodaySummary>> => {
  const r = await upcoming(ws);
  return r.ok ? { ok: true, data: summariseVisits(r.data.rows, new Date(), r.data.truncated) } : r;
});

export const doctors = cache(async (ws: string): Promise<Settled<DoctorsSummary>> => {
  const [links, timings] = await Promise.all([
    settle(() => loadLinks(ws)),
    settle(() => loadClinicTimings(ws)),
  ]);
  return links.ok && timings.ok
    ? { ok: true, data: summariseDoctors(links.data.links, timings.data) }
    : { ok: false };
});

export const profile = cache((ws: string) => settle(() => loadClinicProfile(ws)));
export const hours = cache((ws: string) => settle(() => loadClinicHours(ws)));
export const team = cache((ws: string) => settle(() => loadClinicTeam(ws)));
export const statements = cache((ws: string) => settle(() => loadClinicStatements(ws)));
export const notices = cache((ws: string) => settle(() => loadWorkspaceNotices(ws)));
/** Best-effort reads (§10.3): their loaders already turn failures into null. */
export const transfer = cache(
  async (ws: string) => (await loadOwnerTransfer(ws).catch(() => null)) ?? null,
);
/** OF1. */
export const offersUnmarked = cache((ws: string) => loadOffersUnmarked(ws).catch(() => null));
export const listing = cache(
  async (ws: string) => (await myListingStatus(ws).catch(() => null)) ?? null,
);

// ---------- D2: the doctor's reads (docs/specs/doctor-d2-dashboard.md §2) ----------

export const clinics = cache(async (ws: string): Promise<Settled<DoctorsSummary>> => {
  const [links, timings] = await Promise.all([
    settle(() => loadLinks(ws)),
    settle(() => loadDoctorTimings(ws)),
  ]);
  return links.ok && timings.ok
    ? { ok: true, data: summariseClinics(links.data.links, timings.data) }
    : { ok: false };
});
export const doctorTimings = cache((ws: string) => settle(() => loadDoctorTimings(ws)));
export const doctorProfile = cache((ws: string) => settle(() => loadDoctorProfile(ws)));
export const doctorWeeks = cache((ws: string) => settle(() => loadDoctorWeeks(ws)));
