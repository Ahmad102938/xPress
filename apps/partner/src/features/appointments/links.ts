import { workspaceHref } from "@/portal/nav";
import type { AppointmentView } from "./data";

/**
 * C7c (docs/specs/clinic-c7c-appointment-detail.md §3): the one place that builds appointment links, so list rows,
 * Back links and notices always agree. Clinic: clinic/appointments, doctor: doctor/consultations.
 */
export type AppointmentSide = "clinic" | "doctor";

export const LIST_SEGMENT: Record<AppointmentSide, string> = {
  clinic: "clinic/appointments",
  doctor: "doctor/consultations",
};

const REFERENCE = /^APT-[A-Z2-9]{8}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A reference from the URL: trimmed and upper-cased, or null when it can never be a visit (no database call). */
export function normaliseReference(raw: string | undefined | null): string | null {
  const value = decodeURIComponent(String(raw ?? ""))
    .trim()
    .toUpperCase();
  return REFERENCE.test(value) ? value : null;
}

/** `?view=`: an unknown value falls back to Upcoming. */
export function parseView(raw: unknown): AppointmentView {
  return raw === "past" || raw === "cancelled" ? raw : "upcoming";
}

/** `?from=` (Upcoming only): a calendar day, else null (the database's default, today). */
export function parseFrom(raw: unknown, view: AppointmentView): string | null {
  return view === "upcoming" && typeof raw === "string" && DAY.test(raw) ? raw : null;
}

function query(view: AppointmentView | undefined, from: string | null | undefined): string {
  const q = new URLSearchParams();
  if (view && view !== "upcoming") q.set("view", view);
  if (view === "upcoming" || view === undefined) {
    if (from) q.set("from", from);
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** The list for a side, keeping the view (and week) the user was on. */
export function appointmentListHref(
  workspaceId: string,
  side: AppointmentSide,
  view?: AppointmentView,
  from?: string | null,
): string {
  return `${workspaceHref(workspaceId, LIST_SEGMENT[side])}${query(view, from)}`;
}

/** One visit's page; the view (and week) ride along so Back returns to the same list. */
export function appointmentHref(
  workspaceId: string,
  side: AppointmentSide,
  reference: string,
  view?: AppointmentView,
  from?: string | null,
): string {
  return `${workspaceHref(workspaceId, `${LIST_SEGMENT[side]}/${encodeURIComponent(reference)}`)}${query(view, from)}`;
}

/** Monday-free week paging for Upcoming: the day `days` after `from` (YYYY-MM-DD, calendar arithmetic in UTC). */
export function shiftDay(from: string, days: number): string {
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
