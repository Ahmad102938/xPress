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
  /** D2 redesign: the public references, to group visits by clinic or doctor. */
  doctorReference?: string;
  clinicReference?: string;
  startsAt: string;
  endsAt: string;
  feePaise: number;
  /** OF1: what an HCQ offer takes off, and what the patient pays at the clinic. The database decides both. */
  discountPaise: number;
  toPayPaise: number;
  status: "confirmed" | "checked_in" | "completed" | "no_show" | "cancelled";
  cancelledSide: string | null;
  cancelCode: string | null;
  needsAttention: boolean;
  /**
   * BP0a B6: what the clinic or doctor may do now, decided by the database (`appointment_status_allowed`,
   * windows from settings). The list shows only these buttons; a missing key means no (fail closed).
   */
  can: {
    checkIn: boolean;
    complete: boolean;
    noShow: boolean;
    cancel: boolean;
    /** OF1: the clinic may change completed into no-show and back while the marking window is open. */
    correct: boolean;
  };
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
        doctorReference: str(obj(a.doctor).reference) ?? "",
        clinicReference: str(obj(a.clinic).reference) ?? "",
        startsAt: str(a.starts_at) ?? "",
        endsAt: str(a.ends_at) ?? "",
        feePaise: typeof a.fee_paise === "number" ? a.fee_paise : 0,
        discountPaise: typeof a.discount_paise === "number" ? a.discount_paise : 0,
        toPayPaise:
          typeof a.to_pay_paise === "number"
            ? a.to_pay_paise
            : typeof a.fee_paise === "number"
              ? a.fee_paise
              : 0,
        status: a.status as PartnerAppointment["status"],
        cancelledSide: str(a.cancelled_side),
        cancelCode: str(a.cancel_code),
        needsAttention: a.needs_attention === true,
        can: {
          checkIn: a.can_check_in === true,
          complete: a.can_complete === true,
          noShow: a.can_no_show === true,
          cancel: a.can_cancel === true,
          correct: a.can_correct === true,
        },
      },
    ];
  });
}

type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;

/** C7c: errors that mean "this list or visit is not available to you" (shown in the shell, never an error page). */
function notAvailable(message: string | undefined): boolean {
  return message === "not_found" || (message ?? "").startsWith("invalid_field:");
}

/** C7c (docs/specs/clinic-c7c-appointment-detail.md §4): one list view, decided by the database. */
export type AppointmentView = "upcoming" | "past" | "cancelled";
export type WorkspaceRole = "owner" | "clinic_admin" | "clinic_staff" | "doctor";
const ROLES = new Set<WorkspaceRole>(["owner", "clinic_admin", "clinic_staff", "doctor"]);
const VIEWS = new Set<AppointmentView>(["upcoming", "past", "cancelled"]);

export interface AppointmentList {
  view: AppointmentView;
  from: string;
  to: string;
  role: WorkspaceRole;
  truncated: boolean;
  rows: PartnerAppointment[];
}

export function parseAppointmentList(raw: unknown): AppointmentList | null {
  const o = obj(raw);
  const view = str(o.view);
  const role = str(o.role);
  if (!view || !VIEWS.has(view as AppointmentView) || !role || !ROLES.has(role as WorkspaceRole))
    return null;
  return {
    view: view as AppointmentView,
    from: str(o.from) ?? "",
    to: str(o.to) ?? "",
    role: role as WorkspaceRole,
    truncated: o.truncated === true,
    rows: parsePartnerAppointments(o.rows),
  };
}

/** C7c: a clinic's or doctor's visits for one view; null when the view or week is not available to the caller. */
export async function loadAppointmentList(
  workspaceId: string,
  view: AppointmentView,
  from: string | null,
): Promise<AppointmentList | null> {
  const supabase = await createClient();
  const { data, error } = await (supabase.rpc as unknown as Rpc)("my_workspace_appointment_list", {
    p_workspace: workspaceId,
    p_view: view,
    p_from: from,
  });
  if (error) {
    if (notAvailable(error.message)) return null;
    throw new GateUnavailableError();
  }
  return parseAppointmentList(data);
}

/** C7c §5.5: one event of a visit's history. `at` is null for things the patient did (date only). */
export interface AppointmentEvent {
  event:
    "booked" | "rescheduled" | "checked_in" | "completed" | "no_show" | "cancelled" | "moved_away";
  on: string | null;
  at: string | null;
  side: "patient" | "clinic" | "doctor" | null;
  code: string | null;
}
const EVENTS = new Set([
  "booked",
  "rescheduled",
  "checked_in",
  "completed",
  "no_show",
  "cancelled",
  "moved_away",
]);
const SIDES = new Set(["patient", "clinic", "doctor"]);

export interface AppointmentDetail extends PartnerAppointment {
  createdOn: string | null;
  paymentMode: string | null;
  doctorSpeciality: string | null;
  clinicAddress: string | null;
  role: WorkspaceRole;
  history: AppointmentEvent[];
  unreadNoticeIds: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseAppointmentDetail(raw: unknown): AppointmentDetail | null {
  const row = parsePartnerAppointments([raw])[0];
  const o = obj(raw);
  const role = str(o.role);
  if (!row || !row.reference || !role || !ROLES.has(role as WorkspaceRole)) return null;
  const history = (Array.isArray(o.history) ? o.history : []).flatMap((x): AppointmentEvent[] => {
    const e = obj(x);
    const event = str(e.event);
    if (!event || !EVENTS.has(event)) return [];
    const side = str(e.side);
    return [
      {
        event: event as AppointmentEvent["event"],
        on: str(e.on),
        at: str(e.at),
        side: side && SIDES.has(side) ? (side as AppointmentEvent["side"]) : null,
        code: str(e.code),
      },
    ];
  });
  return {
    ...row,
    createdOn: str(o.created_on),
    paymentMode: str(o.payment_mode),
    doctorSpeciality: str(obj(o.doctor).speciality),
    clinicAddress: str(obj(o.clinic).address),
    role: role as WorkspaceRole,
    history,
    unreadNoticeIds: (Array.isArray(o.unread_notice_ids) ? o.unread_notice_ids : []).filter(
      (id): id is string => typeof id === "string" && UUID.test(id),
    ),
  };
}

/** C7c: one visit by reference; null when the caller cannot open it (unknown, another party, outside the window). */
export async function loadAppointmentDetail(
  workspaceId: string,
  reference: string,
): Promise<AppointmentDetail | null> {
  const supabase = await createClient();
  const { data, error } = await (supabase.rpc as unknown as Rpc)("my_workspace_appointment", {
    p_workspace: workspaceId,
    p_reference: reference,
  });
  if (error) {
    if (notAvailable(error.message)) return null;
    throw new GateUnavailableError();
  }
  return parseAppointmentDetail(data);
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
    | "owner_transfer_declined"
    | "clinic_photo_hidden"
    | "clinic_custom_tag_removed";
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
  "clinic_photo_hidden", // C11
  "clinic_custom_tag_removed",
]);

/** C7b-2: the shell's bell and Appointments badge for a real clinic or doctor (latest 50 notices). */
export async function workspaceNoticeCounts(ws: {
  id: string;
}): Promise<{ unread: number; appointmentUpdates: number } | null> {
  const notices = await loadWorkspaceNotices(ws.id);
  if (!notices) return null;
  const unread = notices.filter((n) => n.unread);
  return {
    unread: unread.length,
    appointmentUpdates: unread.filter((n) => n.kind.startsWith("appointment_")).length,
  };
}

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
  /** OF1: discounts HCQ repays, those lost because the visit was not marked, and corrections (positive: to the clinic). */
  offersPaise: number;
  unmarkedOffersPaise: number;
  adjustmentsPaise: number;
  amountDuePaise: number;
  /** OF1: who pays: the clinic pays HCQ, or HCQ pays the clinic ("partner"). */
  dueTo: "hcq" | "partner";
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
        const s = parseStatement(x);
        return s ? [s] : [];
      });
}

function parseStatement(raw: unknown): ClinicStatement | null {
  const s = obj(raw);
  if (typeof s.id !== "string") return null;
  return {
    id: s.id,
    weekStart: str(s.week_start) ?? "",
    visits: n(s.visits),
    unmarked: n(s.unmarked),
    noShows: n(s.no_shows),
    feesPaise: n(s.fees_paise),
    feeBps: n(s.fee_bps),
    platformFeePaise: n(s.platform_fee_paise),
    offersPaise: n(s.offers_paise),
    unmarkedOffersPaise: n(s.unmarked_offers_paise),
    adjustmentsPaise: n(s.adjustments_paise),
    amountDuePaise: n(s.amount_due_paise),
    dueTo: s.due_to === "partner" ? "partner" : "hcq",
    status: s.status === "settled" ? "settled" : "issued",
    settledOn: str(s.settled_on),
  };
}

/** OF1: one statement with its visits (never the patient) and corrections. */
export interface ClinicStatementDetail extends ClinicStatement {
  items: {
    reference: string;
    startsAt: string;
    doctor: string;
    feePaise: number;
    offerPaise: number;
    /** HCQ's reason for not repaying this visit's offer. */
    excluded: string | null;
  }[];
  adjustments: { reference: string; amountPaise: number; reason: string }[];
}

export function parseStatementDetail(raw: unknown): ClinicStatementDetail | null {
  const s = parseStatement(raw);
  const o = obj(raw);
  return (
    s && {
      ...s,
      items: (Array.isArray(o.items) ? o.items : []).map((x) => ({
        reference: str(obj(x).reference) ?? "",
        startsAt: str(obj(x).starts_at) ?? "",
        doctor: str(obj(x).doctor) ?? "",
        feePaise: n(obj(x).fee_paise),
        offerPaise: n(obj(x).offer_paise),
        excluded: str(obj(x).offer_excluded),
      })),
      adjustments: (Array.isArray(o.adjustments) ? o.adjustments : []).map((x) => ({
        reference: str(obj(x).reference) ?? "",
        amountPaise: n(obj(x).amount_paise),
        reason: str(obj(x).reason) ?? "",
      })),
    }
  );
}

/** OF1: null when the statement is not this clinic's. */
export async function loadClinicStatement(
  workspaceId: string,
  id: string,
): Promise<ClinicStatementDetail | null> {
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const { data, error } = await (supabase.rpc as unknown as Rpc)("my_clinic_statement", {
    p_workspace: workspaceId,
    p_id: id,
  });
  if (error) {
    if (notAvailable(error.message)) return null;
    throw new GateUnavailableError();
  }
  return parseStatementDetail(data);
}

/** OF1: visits with an offer that ended and still need an outcome, or HCQ does not repay them. Best-effort. */
export interface OffersUnmarked {
  visits: number;
  offersPaise: number;
  firstDeadline: string;
}
export async function loadOffersUnmarked(workspaceId: string): Promise<OffersUnmarked | null> {
  const supabase = await createClient();
  const { data, error } = await (supabase.rpc as unknown as Rpc)("my_clinic_offers_unmarked", {
    p_workspace: workspaceId,
  });
  const o = obj(data);
  const firstDeadline = str(o.first_deadline);
  return error || !firstDeadline || n(o.visits) < 1
    ? null
    : { visits: n(o.visits), offersPaise: n(o.offers_paise), firstDeadline };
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
