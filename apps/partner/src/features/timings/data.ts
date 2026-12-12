import { createClient } from "@acurexpress/db/server";
import { GateUnavailableError } from "@/features/gate/gate";

/** C5a (docs/specs/clinic-c5a-doctor-timings.md §7): doctor timings, from the database only. */
export type Week = Record<string, [string, string][]>;
export interface ScheduleVersion {
  id: string;
  week: Week;
  slotMinutes: number;
  effectiveFrom: string;
  declineReason: string | null;
}
export interface Place {
  current: ScheduleVersion | null;
  upcoming: ScheduleVersion[];
  proposed: ScheduleVersion | null;
  lastDeclined: ScheduleVersion | null;
}
export interface LinkPlace extends Place {
  linkId: string;
  live: boolean;
  clinic: { reference: string; name: string };
  doctor: { reference: string; name: string; speciality: string | null };
  clinicWeek: Week;
  modeOffered: boolean;
  outsideClinicHours: boolean;
  leave: { startsOn: string; endsOn: string }[];
  /** C5b */
  feePaise: number | null;
  feeOutsideLimits: boolean;
  visitsOff: boolean;
}
export interface Limits {
  slotMinutesDefault: number;
  maxIntervalsPerDay: number;
  leadDays: number;
}
export interface DoctorTimings extends Limits {
  consultMode: string;
  /** C5b */
  feeLimits: { min: number; max: number };
  online: Place & { modeOffered: boolean; feePaise: number | null; feeOutsideLimits: boolean };
  clinics: LinkPlace[];
  leave: { id: string; startsOn: string; endsOn: string }[];
}
export interface ClinicTimings extends Limits {
  clinicWeek: Week;
  doctors: LinkPlace[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown, d: number): number => (typeof v === "number" ? v : d);

export function parseWeek(v: unknown): Week {
  const o = obj(v);
  const out: Week = {};
  for (const d of ["1", "2", "3", "4", "5", "6", "7"]) {
    const list = Array.isArray(o[d]) ? (o[d] as unknown[]) : [];
    out[d] = list.flatMap((i) =>
      Array.isArray(i) && typeof i[0] === "string" && typeof i[1] === "string"
        ? [[i[0], i[1]] as [string, string]]
        : [],
    );
  }
  return out;
}

function version(v: unknown): ScheduleVersion | null {
  const o = obj(v);
  if (typeof o.id !== "string") return null;
  return {
    id: o.id,
    week: parseWeek(o.week),
    slotMinutes: num(o.slot_minutes, 15),
    effectiveFrom: str(o.effective_from) ?? "",
    declineReason: str(o.decline_reason),
  };
}

function place(v: unknown): Place {
  const o = obj(v);
  return {
    current: version(o.current),
    upcoming: (Array.isArray(o.upcoming) ? o.upcoming : []).flatMap((x) => {
      const r = version(x);
      return r ? [r] : [];
    }),
    proposed: version(o.proposed),
    lastDeclined: version(o.last_declined),
  };
}

const leaveList = (v: unknown) =>
  (Array.isArray(v) ? v : []).flatMap((x) => {
    const o = obj(x);
    return typeof o.starts_on === "string" && typeof o.ends_on === "string"
      ? [{ id: str(o.id) ?? "", startsOn: o.starts_on, endsOn: o.ends_on }]
      : [];
  });

function linkPlace(v: unknown): LinkPlace | null {
  const o = obj(v);
  if (typeof o.link_id !== "string") return null;
  const c = obj(o.clinic);
  const d = obj(o.doctor);
  return {
    ...place(o),
    linkId: o.link_id,
    live: o.live === true,
    clinic: { reference: str(c.reference) ?? "", name: str(c.name) ?? "" },
    doctor: {
      reference: str(d.reference) ?? "",
      name: str(d.name) ?? "",
      speciality: str(d.speciality),
    },
    clinicWeek: parseWeek(o.clinic_week),
    modeOffered: o.mode_offered === true,
    outsideClinicHours: o.outside_clinic_hours === true,
    leave: leaveList(o.leave).map(({ startsOn, endsOn }) => ({ startsOn, endsOn })),
    feePaise: typeof o.fee_paise === "number" ? o.fee_paise : null,
    feeOutsideLimits: o.fee_outside_limits === true,
    visitsOff: o.visits_off === true,
  };
}

const limits = (r: Obj): Limits => ({
  slotMinutesDefault: num(r.slot_minutes_default, 15),
  maxIntervalsPerDay: num(r.max_intervals_per_day, 4),
  leadDays: num(r.lead_days, 60),
});

export function parseDoctorTimings(raw: unknown): DoctorTimings | null {
  const r = obj(raw);
  if (!r.online) return null;
  return {
    ...limits(r),
    consultMode: str(r.consult_mode) ?? "both",
    feeLimits: { min: num(obj(r.fee_limits).min, 10000), max: num(obj(r.fee_limits).max, 500000) },
    online: {
      ...place(r.online),
      modeOffered: obj(r.online).mode_offered === true,
      feePaise:
        typeof obj(r.online).fee_paise === "number" ? (obj(r.online).fee_paise as number) : null,
      feeOutsideLimits: obj(r.online).fee_outside_limits === true,
    },
    clinics: (Array.isArray(r.clinics) ? r.clinics : []).flatMap((x) => {
      const l = linkPlace(x);
      return l ? [l] : [];
    }),
    leave: leaveList(r.leave),
  };
}

export function parseClinicTimings(raw: unknown): ClinicTimings | null {
  const r = obj(raw);
  if (!r.clinic_week && !Array.isArray(r.doctors)) return null;
  return {
    ...limits(r),
    clinicWeek: parseWeek(r.clinic_week),
    doctors: (Array.isArray(r.doctors) ? r.doctors : []).flatMap((x) => {
      const l = linkPlace(x);
      return l ? [l] : [];
    }),
  };
}

async function read(fn: string, workspaceId: string): Promise<unknown | null> {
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
  return data;
}

export async function loadDoctorTimings(workspaceId: string): Promise<DoctorTimings | null> {
  const data = await read("my_doctor_schedules", workspaceId);
  return data === null ? null : parseDoctorTimings(data);
}

export async function loadClinicTimings(workspaceId: string): Promise<ClinicTimings | null> {
  const data = await read("my_clinic_doctor_schedules", workspaceId);
  return data === null ? null : parseClinicTimings(data);
}

/** C5b: a slot preview. */
export interface SlotPreview {
  unavailable: "mode_not_offered" | "link_not_live" | "visits_off" | "no_timings" | null;
  slots: { startsAt: string; endsAt: string }[];
}
export function parseSlots(raw: unknown): SlotPreview {
  const r = obj(raw);
  const u = r.unavailable;
  return {
    unavailable:
      u === "mode_not_offered" || u === "link_not_live" || u === "visits_off" || u === "no_timings"
        ? u
        : null,
    slots: (Array.isArray(r.slots) ? r.slots : []).flatMap((x) => {
      const s = obj(x);
      return typeof s.starts_at === "string" && typeof s.ends_at === "string"
        ? [{ startsAt: s.starts_at, endsAt: s.ends_at }]
        : [];
    }),
  };
}
