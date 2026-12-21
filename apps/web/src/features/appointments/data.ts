import type { ServerClient } from "@/features/auth/server/profile-guard";

/** C7a (docs/specs/clinic-c7a-at-clinic-booking.md §6): the account's appointments, read with its own session. */
export type AppointmentTab = "upcoming" | "past" | "cancelled";
export interface PatientAppointment {
  id: string;
  reference: string;
  patientName: string;
  doctor: { reference: string; name: string; speciality: string | null };
  clinic: { reference: string; name: string; address: string };
  startsAt: string;
  endsAt: string;
  feePaise: number;
  status: "confirmed" | "checked_in" | "completed" | "no_show" | "cancelled";
  cancelledSide: string | null;
  cancelCode: string | null;
  canCancel: boolean;
  /** C7b-1 */
  canReschedule: boolean;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const STATUSES = new Set(["confirmed", "checked_in", "completed", "no_show", "cancelled"]);

export function parseAppointments(raw: unknown): PatientAppointment[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): PatientAppointment[] => {
    const a = obj(x);
    if (typeof a.id !== "string" || typeof a.status !== "string" || !STATUSES.has(a.status))
      return [];
    const d = obj(a.doctor);
    const c = obj(a.clinic);
    return [
      {
        id: a.id,
        reference: str(a.reference) ?? "",
        patientName: str(a.patient_name) ?? "",
        doctor: {
          reference: str(d.reference) ?? "",
          name: str(d.name) ?? "",
          speciality: str(d.speciality),
        },
        clinic: {
          reference: str(c.reference) ?? "",
          name: str(c.name) ?? "",
          address: str(c.address) ?? "",
        },
        startsAt: str(a.starts_at) ?? "",
        endsAt: str(a.ends_at) ?? "",
        feePaise: typeof a.fee_paise === "number" ? a.fee_paise : 0,
        status: a.status as PatientAppointment["status"],
        cancelledSide: str(a.cancelled_side),
        cancelCode: str(a.cancel_code),
        canCancel: a.can_cancel === true,
        canReschedule: a.can_reschedule === true,
      },
    ];
  });
}

export async function loadAppointments(
  supabase: ServerClient,
  tab: AppointmentTab,
): Promise<PatientAppointment[] | null> {
  const { data, error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: unknown }>
  ).bind(supabase)("my_appointments", { p_tab: tab });
  if (error) return null;
  return parseAppointments(data);
}

/** C7b-2: notices for the account (a clinic or doctor cancelled, or a visit needs attention). */
export interface PatientNotice {
  id: string;
  kind: "cancelled_by_clinic" | "cancelled_by_doctor" | "needs_attention";
  createdAt: string;
  unread: boolean;
  reference: string;
  startsAt: string;
  doctorName: string;
  clinicName: string;
}
const NOTICE_KINDS = new Set(["cancelled_by_clinic", "cancelled_by_doctor", "needs_attention"]);

export async function loadPatientNotices(supabase: ServerClient): Promise<PatientNotice[]> {
  const { data, error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: unknown }>
  ).bind(supabase)("my_patient_notifications", {});
  if (error) return [];
  return (Array.isArray(data) ? data : []).flatMap((x): PatientNotice[] => {
    const n = obj(x);
    if (typeof n.id !== "string" || typeof n.kind !== "string" || !NOTICE_KINDS.has(n.kind))
      return [];
    return [
      {
        id: n.id,
        kind: n.kind as PatientNotice["kind"],
        createdAt: str(n.created_at) ?? "",
        unread: n.read_at === null || n.read_at === undefined,
        reference: str(n.reference) ?? "",
        startsAt: str(n.starts_at) ?? "",
        doctorName: str(n.doctor_name) ?? "",
        clinicName: str(n.clinic_name) ?? "",
      },
    ];
  });
}
