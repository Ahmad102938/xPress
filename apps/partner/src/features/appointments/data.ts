import { createClient } from "@acurexpress/db/server";
import { GateUnavailableError } from "@/features/gate/gate";

/** C7a (docs/specs/clinic-c7a-at-clinic-booking.md §6): a clinic's or doctor's appointments (no health data). */
export interface PartnerAppointment {
  id: string;
  reference: string;
  patientName: string;
  patientPhone: string | null;
  doctorName: string;
  clinicName: string;
  startsAt: string;
  endsAt: string;
  feePaise: number;
  status: "confirmed" | "checked_in" | "completed" | "no_show" | "cancelled";
  cancelledSide: string | null;
  cancelCode: string | null;
  needsAttention: boolean;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const STATUSES = new Set(["confirmed", "checked_in", "completed", "no_show", "cancelled"]);

export function parsePartnerAppointments(raw: unknown): PartnerAppointment[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): PartnerAppointment[] => {
    const a = obj(x);
    if (typeof a.id !== "string" || typeof a.status !== "string" || !STATUSES.has(a.status))
      return [];
    return [
      {
        id: a.id,
        reference: str(a.reference) ?? "",
        patientName: str(a.patient_name) ?? "",
        patientPhone: str(a.patient_phone),
        doctorName: str(obj(a.doctor).name) ?? "",
        clinicName: str(obj(a.clinic).name) ?? "",
        startsAt: str(a.starts_at) ?? "",
        endsAt: str(a.ends_at) ?? "",
        feePaise: typeof a.fee_paise === "number" ? a.fee_paise : 0,
        status: a.status as PartnerAppointment["status"],
        cancelledSide: str(a.cancelled_side),
        cancelCode: str(a.cancel_code),
        needsAttention: a.needs_attention === true,
      },
    ];
  });
}

export async function loadPartnerAppointments(
  side: "clinic" | "doctor",
  workspaceId: string,
  from: string,
  days: number,
): Promise<PartnerAppointment[] | null> {
  const supabase = await createClient();
  const { data, error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>
  )(side === "clinic" ? "my_clinic_appointments" : "my_doctor_appointments", {
    p_workspace: workspaceId,
    p_from: from,
    p_days: days,
  });
  if (error) {
    if (error.message === "not_found") return null;
    throw new GateUnavailableError();
  }
  return parsePartnerAppointments(data);
}

/** C7b-2 (docs/specs/clinic-c7b2-booking-notices.md §6): booking notices for a clinic member or the doctor. */
export interface WorkspaceNotice {
  id: string;
  kind:
    | "appointment_booked"
    | "appointment_moved"
    | "appointment_cancelled"
    | "appointment_attention"
    | "clinic_paused"
    | "clinic_resumed"
    | "clinic_closed"
    | "clinic_reopened"
    | "owner_transfer_proposed"
    | "owner_transfer_done"
    | "owner_transfer_declined";
  createdAt: string;
  unread: boolean;
  reference: string | null;
  startsAt: string | null;
}
const NOTICE_KINDS = new Set([
  "appointment_booked",
  "appointment_moved",
  "appointment_cancelled",
  "appointment_attention",
  "clinic_paused", // C10a
  "clinic_resumed",
  "clinic_closed",
  "clinic_reopened",
  "owner_transfer_proposed", // C10b
  "owner_transfer_done",
  "owner_transfer_declined",
]);

export async function loadWorkspaceNotices(workspaceId: string): Promise<WorkspaceNotice[] | null> {
  const supabase = await createClient();
  const { data, error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>
  )("my_workspace_notifications", { p_workspace: workspaceId });
  if (error) {
    if (error.message === "not_found") return null;
    throw new GateUnavailableError();
  }
  return (Array.isArray(data) ? data : []).flatMap((x): WorkspaceNotice[] => {
    const n = obj(x);
    if (typeof n.id !== "string" || typeof n.kind !== "string" || !NOTICE_KINDS.has(n.kind))
      return [];
    return [
      {
        id: n.id,
        kind: n.kind as WorkspaceNotice["kind"],
        createdAt: str(n.created_at) ?? "",
        unread: n.read_at === null || n.read_at === undefined,
        reference: str(n.reference),
        startsAt: str(n.starts_at),
      },
    ];
  });
}

/** C8a (docs/specs/clinic-c8a-weekly-statements.md §6): a clinic's weekly statements, or a doctor's weekly visits. */
export interface ClinicStatement {
  id: string;
  weekStart: string;
  visits: number;
  unmarked: number;
  noShows: number;
  feesPaise: number;
  feeBps: number;
  platformFeePaise: number;
  amountDuePaise: number;
  status: "issued" | "settled";
  settledOn: string | null;
}
export interface DoctorWeek {
  weekStart: string;
  clinic: string;
  visits: number;
  feesPaise: number;
}
const n = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);

async function rpcRead(fn: string, workspaceId: string): Promise<unknown[] | null> {
  const supabase = await createClient();
  const { data, error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>
  )(fn, { p_workspace: workspaceId });
  if (error) {
    if (error.message === "not_found") return null;
    throw new GateUnavailableError();
  }
  return Array.isArray(data) ? data : [];
}

export async function loadClinicStatements(workspaceId: string): Promise<ClinicStatement[] | null> {
  const rows = await rpcRead("my_clinic_statements", workspaceId);
  return rows === null
    ? null
    : rows.flatMap((x): ClinicStatement[] => {
        const s = obj(x);
        if (typeof s.id !== "string") return [];
        return [
          {
            id: s.id,
            weekStart: str(s.week_start) ?? "",
            visits: n(s.visits),
            unmarked: n(s.unmarked),
            noShows: n(s.no_shows),
            feesPaise: n(s.fees_paise),
            feeBps: n(s.fee_bps),
            platformFeePaise: n(s.platform_fee_paise),
            amountDuePaise: n(s.amount_due_paise),
            status: s.status === "settled" ? "settled" : "issued",
            settledOn: str(s.settled_on),
          },
        ];
      });
}

export async function loadDoctorWeeks(workspaceId: string): Promise<DoctorWeek[] | null> {
  const rows = await rpcRead("my_doctor_earnings", workspaceId);
  return rows === null
    ? null
    : rows.flatMap((x): DoctorWeek[] => {
        const w = obj(x);
        return typeof w.week_start === "string"
          ? [
              {
                weekStart: w.week_start,
                clinic: str(w.clinic) ?? "",
                visits: n(w.visits),
                feesPaise: n(w.fees_paise),
              },
            ]
          : [];
      });
}
