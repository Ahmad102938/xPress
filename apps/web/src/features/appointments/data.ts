import type { ServerClient } from "@/features/auth/server/profile-guard";
import { withOneRetry, type RpcResult } from "./retry";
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
  /** The doctor's fee. */
  feePaise: number;
  /** OF1: what HCQ pays of it (0 without an offer), and what the patient pays at the clinic. */
  discountPaise: number;
  toPayPaise: number;
  offer: { titleEn: string; titleHi: string } | null;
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

/** A discount is a whole amount above 0 and below the fee; anything else counts as none (an older database sends none). */
const paidByOffer = (v: unknown, fee: number) =>
  typeof v === "number" && Number.isInteger(v) && v > 0 && v < fee ? v : 0;

export function parseAppointments(raw: unknown): PatientAppointment[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): PatientAppointment[] => {
    const a = obj(x);
    if (typeof a.id !== "string" || typeof a.status !== "string" || !STATUSES.has(a.status))
      return [];
    const d = obj(a.doctor);
    const c = obj(a.clinic);
    const fee = typeof a.fee_paise === "number" ? a.fee_paise : 0;
    const discount = paidByOffer(a.discount_paise, fee);
    const o = obj(a.offer);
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
        feePaise: fee,
        discountPaise: discount,
        toPayPaise: fee - discount,
        offer:
          discount > 0 && typeof o.title_en === "string" && typeof o.title_hi === "string"
            ? { titleEn: o.title_en, titleHi: o.title_hi }
            : null,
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

/** PA1 (docs/specs/patient-appointment-detail.md §4.1, §5.1): one visit with its history, read by id. */
export type DetailEvent =
  "booked" | "rescheduled" | "checked_in" | "completed" | "no_show" | "cancelled" | "moved_away";
export type DetailSide = "patient" | "clinic" | "doctor" | "hcq" | null;
export type DetailPhase = "ahead" | "awaiting" | "unrecorded" | "closed";
export interface PatientAppointmentDetail extends PatientAppointment {
  clinic: PatientAppointment["clinic"] & { listed: boolean; logo: string | null };
  createdAt: string;
  directions: { lat: number; lng: number } | null;
  phase: DetailPhase;
  history: { event: DetailEvent; at: string; side: DetailSide }[];
}

const EVENTS = new Set<string>([
  "booked",
  "rescheduled",
  "checked_in",
  "completed",
  "no_show",
  "cancelled",
  "moved_away",
]);
const SIDES = new Set<string>(["patient", "clinic", "doctor", "hcq"]);
const PHASES = new Set<string>(["ahead", "awaiting", "unrecorded", "closed"]);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Pure: the RPC's JSON to the page's shape; null when the row can't be trusted (fail closed). */
export function parseAppointmentDetail(raw: unknown): PatientAppointmentDetail | null {
  const base = parseAppointments([raw])[0];
  const r = obj(raw);
  if (!base || typeof r.phase !== "string" || !PHASES.has(r.phase)) return null;
  const c = obj(r.clinic);
  const pin = obj(r.directions);
  const logo = str(c.logo);
  return {
    ...base,
    clinic: {
      ...base.clinic,
      listed: c.listed === true,
      logo: logo && /^[0-9a-f-]{1,36}$/i.test(logo) ? logo : null,
    },
    createdAt: str(r.created_at) ?? "",
    directions:
      finite(pin.lat) && finite(pin.lng) && Math.abs(pin.lat) <= 90 && Math.abs(pin.lng) <= 180
        ? { lat: pin.lat, lng: pin.lng }
        : null,
    phase: r.phase as DetailPhase,
    history: (Array.isArray(r.history) ? r.history : []).flatMap((x) => {
      const e = obj(x);
      const at = str(e.at);
      if (typeof e.event !== "string" || !EVENTS.has(e.event) || !at) return [];
      const side = typeof e.side === "string" && SIDES.has(e.side) ? (e.side as DetailSide) : null;
      return [{ event: e.event as DetailEvent, at, side }];
    }),
  };
}

/**
 * PA1 §5.1: `not_found` / `invalid_input` give "not_found"; a busy error is retried once; anything else (including a
 * function missing before the migration) and an unparsable row give null, the "unavailable" card.
 */
export async function loadAppointmentDetail(
  supabase: ServerClient,
  id: string,
): Promise<PatientAppointmentDetail | "not_found" | null> {
  const { data, error } = await withOneRetry(() =>
    (
      supabase.rpc as unknown as (
        fn: string,
        args: Record<string, unknown>,
      ) => PromiseLike<RpcResult>
    ).bind(supabase)("my_appointment_detail", { p_id: id }),
  );
  if (error) {
    const message = typeof error.message === "string" ? error.message : "";
    return message === "not_found" || message === "invalid_input" ? "not_found" : null;
  }
  return parseAppointmentDetail(data);
}
