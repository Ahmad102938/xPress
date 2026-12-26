import { createClient } from "@acurexpress/db/server";

/** C7a: HCQ's read-only appointment list (never patient name or phone). */
export interface AdminAppointment {
  id: string;
  reference: string;
  clinic: { id: string; name: string };
  doctor: { id: string; name: string };
  startsAt: string;
  status: string;
  cancelledSide: string | null;
  needsAttention: boolean;
}
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** The list filters the database accepts (`admin_appointment_list`'s p_status), in display order. */
export const APPOINTMENT_FILTERS = [
  "all",
  "attention",
  "confirmed",
  "checked_in",
  "completed",
  "no_show",
  "cancelled",
] as const;
export type AppointmentFilter = (typeof APPOINTMENT_FILTERS)[number];

export function parseAppointmentFilter(raw: unknown): AppointmentFilter {
  return APPOINTMENT_FILTERS.includes(raw as AppointmentFilter)
    ? (raw as AppointmentFilter)
    : "all";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A clinic or doctor id from the URL (`?partner=`), or null. */
export function parsePartnerId(raw: unknown): string | null {
  return typeof raw === "string" && UUID.test(raw) ? raw.toLowerCase() : null;
}

/** Latest 200 visits (needs-attention first), optionally for one status and one clinic or doctor. */
export async function appointmentList(
  filter: AppointmentFilter = "all",
  partner: string | null = null,
): Promise<AdminAppointment[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_appointment_list", {
    ...(filter !== "all" ? { p_status: filter } : {}),
    ...(partner ? { p_partner: partner } : {}),
  });
  if (error) return null;
  return (Array.isArray(data) ? data : []).flatMap((x): AdminAppointment[] => {
    const a = obj(x);
    const c = obj(a.clinic);
    const d = obj(a.doctor);
    if (typeof a.id !== "string" || typeof c.id !== "string" || typeof d.id !== "string") return [];
    return [
      {
        id: a.id,
        reference: str(a.reference) ?? "",
        clinic: { id: c.id, name: str(c.name) ?? "" },
        doctor: { id: d.id, name: str(d.name) ?? "" },
        startsAt: str(a.starts_at) ?? "",
        status: str(a.status) ?? "",
        cancelledSide: str(a.cancelled_side),
        needsAttention: a.needs_attention === true,
      },
    ];
  });
}

export async function bookingOpen(): Promise<boolean | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_clinic_booking_open");
  return error ? null : data === true;
}

/** What the dashboard card shows, worked out from the latest visits (the list holds at most 200). */
export interface AppointmentSummary {
  today: number;
  upcoming: number;
  attention: number;
  /** True when the list was full, so the counts are "at least". */
  capped: boolean;
  next: AdminAppointment[];
}

const LIST_CAP = 200;
const istDay = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(iso));

export function summariseAppointments(
  all: AdminAppointment[],
  attention: AdminAppointment[],
  now: Date,
): AppointmentSummary {
  const today = istDay(now.toISOString());
  const active = (a: AdminAppointment) => a.status === "confirmed" || a.status === "checked_in";
  const upcoming = all
    .filter((a) => active(a) && new Date(a.startsAt).getTime() >= now.getTime())
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return {
    today: all.filter((a) => a.status !== "cancelled" && a.startsAt && istDay(a.startsAt) === today)
      .length,
    upcoming: upcoming.length,
    attention: attention.length,
    capped: all.length >= LIST_CAP || attention.length >= LIST_CAP,
    next: upcoming.slice(0, 5),
  };
}
