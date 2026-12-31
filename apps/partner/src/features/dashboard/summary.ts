import type { HoursVM } from "@/portal/data";
import type {
  OffersUnmarked,
  PartnerAppointment,
  WorkspaceNotice,
} from "@/features/appointments/data";
import type {
  ClinicLifecycle,
  ClinicProfileData,
  ClinicTeamVM,
  OwnerTransfer,
} from "@/features/clinic-team/data";
import type { DoctorChange, DoctorProfileData } from "@/features/doctor-profile/data";
import type { PartnerLink } from "@/features/links/data";
import type { ClinicTimings, DoctorTimings, LinkPlace } from "@/features/timings/data";

/**
 * D1 (docs/specs/clinic-d1-dashboard.md): pure summaries of what the database returned. They only count and sort
 * rows; every rule (who can book, what needs attention) was decided by the database.
 */

/** Settled read: a loader that threw, or found nothing it should have, is a failure (§10.4). */
export type Settled<T> = { ok: true; data: T } | { ok: false };

export async function settle<T>(load: () => Promise<T | null>): Promise<Settled<T>> {
  try {
    const data = await load();
    return data === null ? { ok: false } : { ok: true, data };
  } catch {
    return { ok: false };
  }
}

const IST = "Asia/Kolkata";
export const istDay = (iso: string | Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: IST }).format(
    typeof iso === "string" ? new Date(iso) : iso,
  );

/** IST weekday, Monday = 0 … Sunday = 6. */
export function istWeekday(now: Date): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: IST, weekday: "short" }).format(now);
  return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(name);
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ---------- Today and this week (§3.3, §10.5-6) ----------

export interface TodaySummary {
  today: string;
  counts: { total: number; checkedIn: number; completed: number; noShow: number };
  next: PartnerAppointment[];
  week: { day: string; count: number }[];
  weekTotal: number;
  attention: number;
  truncated: boolean;
}

export function summariseVisits(
  rows: PartnerAppointment[],
  now: Date,
  truncated: boolean,
): TodaySummary {
  const today = istDay(now);
  const todays = rows.filter((a) => istDay(a.startsAt) === today);
  const arrived = todays
    .filter((a) => a.status === "checked_in")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const booked = rows
    .filter((a) => a.status === "confirmed" && new Date(a.endsAt).getTime() > now.getTime())
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(today, i);
    return { day, count: rows.filter((a) => istDay(a.startsAt) === day).length };
  });
  return {
    today,
    counts: {
      total: todays.length,
      checkedIn: todays.filter((a) => a.status === "checked_in").length,
      completed: todays.filter((a) => a.status === "completed").length,
      noShow: todays.filter((a) => a.status === "no_show").length,
    },
    next: [...arrived, ...booked].slice(0, 5),
    week,
    weekTotal: week.reduce((n, d) => n + d.count, 0),
    attention: rows.filter((a) => a.needsAttention).length,
    truncated,
  };
}

// ---------- Doctors (§4, §10.1) ----------

export type DoctorReason =
  "noTimings" | "waitingForDoctor" | "noFee" | "visitsOff" | "modeOff" | "startsLater" | "other";

export interface DoctorRow {
  linkId: string;
  /** The other party's public reference (CLN- or DOC-), when timings named it. */
  reference?: string;
  name: string;
  speciality: string | null;
  feePaise: number | null;
  /** null = ready: the database says this doctor can take bookings here. */
  reason: DoctorReason | null;
}

export interface DoctorsSummary {
  active: number;
  waitingForYou: number;
  waitingForHcq: number;
  rows: DoctorRow[];
}

/**
 * One row per active link, with the first reason it can't take bookings (§10.1). Works for both sides: a clinic's
 * places name the doctor, a doctor's places name the clinic (`nameOf`).
 */
export function summariseLinks(
  links: PartnerLink[],
  places: LinkPlace[],
  nameOf: (p: LinkPlace) => { name: string; detail: string | null; reference?: string },
): DoctorsSummary {
  const byLink = new Map(places.map((p) => [p.linkId, p]));
  const active = links.filter((l) => l.state === "active");
  const rows = active.map((l): DoctorRow => {
    const p = byLink.get(l.id);
    let reason: DoctorReason | null = null;
    if (p) {
      if (!p.current && p.upcoming.length === 0)
        reason = p.proposed ? "waitingForDoctor" : "noTimings";
      else if (p.feePaise === null) reason = "noFee";
      else if (p.visitsOff) reason = "visitsOff";
      else if (!p.modeOffered) reason = "modeOff";
      else if (!p.current) reason = "startsLater";
    }
    if (reason === null && !l.canTakeBookings) reason = "other";
    const named = p ? nameOf(p) : { name: l.other.name, detail: l.other.detail };
    return {
      linkId: l.id,
      ...("reference" in named && named.reference ? { reference: named.reference } : {}),
      name: named.name,
      speciality: named.detail,
      feePaise: p?.feePaise ?? null,
      reason,
    };
  });
  return {
    active: active.length,
    waitingForYou: links.filter((l) => l.state === "pending_party" && !l.sentByUs).length,
    waitingForHcq: links.filter((l) => l.state === "pending_hcq").length,
    rows: rows.sort(
      (a, b) =>
        Number(a.reason === null) - Number(b.reason === null) || a.name.localeCompare(b.name),
    ),
  };
}

/** A clinic's doctors (D1). */
export function summariseDoctors(links: PartnerLink[], timings: ClinicTimings): DoctorsSummary {
  return summariseLinks(links, timings.doctors, (p) => ({
    name: p.doctor.name,
    detail: p.doctor.speciality,
  }));
}

/** A doctor's clinics (D2). */
export function summariseClinics(links: PartnerLink[], timings: DoctorTimings): DoctorsSummary {
  return summariseLinks(links, timings.clinics, (p) => ({
    name: p.clinic.name,
    detail: null,
    reference: p.clinic.reference,
  }));
}

// ---------- Today's hours (§10.7) ----------

export type TodayHours =
  | { kind: "closedTemporarily" }
  | { kind: "closed"; note: string | null }
  | {
      kind: "open";
      from: string;
      to: string;
      breaks: { from: string; to: string }[];
      note: string | null;
    };

export function todayHours(hours: HoursVM, now: Date): TodayHours {
  const today = istDay(now);
  const t = hours.temporarilyClosed;
  if (t.on && (!t.from || t.from <= today) && (!t.to || today <= t.to))
    return { kind: "closedTemporarily" };
  const special = hours.specialDays.find((d) => d.date === today);
  if (special) {
    if (special.closed || !special.from || !special.to)
      return { kind: "closed", note: special.note || null };
    return {
      kind: "open",
      from: special.from,
      to: special.to,
      breaks: [],
      note: special.note || null,
    };
  }
  const day = hours.weekly.find((d) => d.day === istWeekday(now));
  if (!day || !day.open) return { kind: "closed", note: null };
  return { kind: "open", from: day.from, to: day.to, breaks: day.breaks, note: null };
}

// ---------- Needs you (§5, §10.2-3) ----------

export type NeedKind =
  | "clinicClosed"
  | "clinicPaused"
  | "ownerTransfer"
  | "offersUnmarked"
  | "visitsAttention"
  | "licenceExpired"
  | "licenceDueSoon"
  | "doctorRequests"
  | "doctorNotBookable"
  | "profileChanges";

export interface Need {
  kind: NeedKind;
  /** The page (after /w/{id}) that fixes it. */
  segment: string;
  count?: number;
  name?: string;
  reason?: DoctorReason;
}

export interface NeedsInput {
  profile: Settled<ClinicProfileData>;
  visits: Settled<TodaySummary>;
  doctors: Settled<DoctorsSummary>;
  /** Best-effort (§10.3): null = nothing to show. */
  transfer: OwnerTransfer | null;
  /** OF1, best-effort: offer visits to mark before HCQ stops repaying them. */
  unmarked?: OffersUnmarked | null;
}

/** The ordered list, and whether "All set" may be claimed (only when every read it depends on loaded). */
export function needsYou(input: NeedsInput): { items: Need[]; complete: boolean } {
  const items: Need[] = [];
  const p = input.profile.ok ? input.profile.data : null;
  const lifecycle: ClinicLifecycle | null = p?.lifecycle ?? null;
  if (lifecycle?.state === "closed")
    items.push({ kind: "clinicClosed", segment: "clinic/profile" });
  else if (lifecycle?.state === "paused")
    items.push({ kind: "clinicPaused", segment: "clinic/profile" });
  if (input.transfer) items.push({ kind: "ownerTransfer", segment: "clinic/team" });
  if (input.unmarked)
    items.push({
      kind: "offersUnmarked",
      segment: "clinic/appointments?view=past",
      count: input.unmarked.visits,
    });
  if (input.visits.ok && input.visits.data.attention > 0)
    items.push({
      kind: "visitsAttention",
      segment: "clinic/appointments",
      count: input.visits.data.attention,
    });
  if (p?.licence.status === "expired")
    items.push({ kind: "licenceExpired", segment: "clinic/profile" });
  else if (p?.licence.status === "due_soon")
    items.push({ kind: "licenceDueSoon", segment: "clinic/profile" });
  if (input.doctors.ok) {
    const d = input.doctors.data;
    if (d.waitingForYou > 0)
      items.push({ kind: "doctorRequests", segment: "clinic/doctors", count: d.waitingForYou });
    for (const r of d.rows)
      if (r.reason && r.reason !== "startsLater")
        items.push({
          kind: "doctorNotBookable",
          segment: r.reason === "other" ? "clinic/doctors" : "clinic/schedule",
          name: r.name,
          reason: r.reason,
        });
  }
  if (p?.review.state === "changes_requested")
    items.push({ kind: "profileChanges", segment: "clinic/profile" });
  return { items, complete: input.profile.ok && input.visits.ok && input.doctors.ok };
}

// ---------- Team (§4) ----------

export function summariseTeam(team: ClinicTeamVM): { active: number; invited: number } {
  return {
    active: team.rows.filter((r) => r.status === "active").length,
    invited: team.rows.filter((r) => r.status === "invited").length,
  };
}

// ---------- D2: the doctor's needs (docs/specs/doctor-d2-dashboard.md §1.2) ----------

export type DoctorNeedKind =
  | "verification"
  | "visitsAttention"
  | "clinicRequests"
  | "timingsProposed"
  | "clinicNotBookable"
  | "agreement";

export interface DoctorNeed {
  kind: DoctorNeedKind;
  segment: string;
  count?: number;
  name?: string;
  reason?: DoctorReason;
  state?: DoctorProfileData["verification"]["state"];
}

const BAD_VERIFICATION = new Set(["expired", "revoked", "checks_lapsed", "credentials_changed"]);

export function doctorNeeds(input: {
  profile: Settled<DoctorProfileData>;
  visits: Settled<TodaySummary>;
  clinics: Settled<DoctorsSummary>;
}): { items: DoctorNeed[]; complete: boolean } {
  const items: DoctorNeed[] = [];
  const p = input.profile.ok ? input.profile.data : null;
  if (p && BAD_VERIFICATION.has(p.verification.state))
    items.push({ kind: "verification", segment: "doctor/profile", state: p.verification.state });
  if (input.visits.ok && input.visits.data.attention > 0)
    items.push({
      kind: "visitsAttention",
      segment: "doctor/consultations",
      count: input.visits.data.attention,
    });
  if (input.clinics.ok) {
    const c = input.clinics.data;
    if (c.waitingForYou > 0)
      items.push({ kind: "clinicRequests", segment: "doctor/clinics", count: c.waitingForYou });
    for (const r of c.rows)
      if (r.reason === "waitingForDoctor")
        items.push({ kind: "timingsProposed", segment: "doctor/availability", name: r.name });
    for (const r of c.rows)
      if (r.reason && r.reason !== "startsLater" && r.reason !== "waitingForDoctor")
        items.push({
          kind: "clinicNotBookable",
          segment: r.reason === "other" ? "doctor/clinics" : "doctor/availability",
          name: r.name,
          reason: r.reason,
        });
  }
  if (p && !p.agreementUploadedOn) items.push({ kind: "agreement", segment: "doctor/profile" });
  return { items, complete: input.profile.ok && input.visits.ok && input.clinics.ok };
}

// ---------- D2 redesign (docs/specs/doctor-d2-dashboard.md §8): hero, schedule, week, fees ----------

/** IST part of the day for the greeting: before 12, before 17, then evening. */
export type DayPart = "morning" | "afternoon" | "evening";
export function dayPart(now: Date): DayPart {
  const h = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: IST, hour: "2-digit", hourCycle: "h23" }).format(
      now,
    ),
  );
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
}

/** Monday of the IST week holding `day` (YYYY-MM-DD). */
export function weekStartOf(day: string): string {
  return addDays(day, -istWeekday(new Date(`${day}T12:00:00+05:30`)));
}

export interface ScheduleDay {
  day: string;
  /** Booked, arrived, done, no-show and cancelled visits of the day, by time. */
  rows: PartnerAppointment[];
  /** Visits that still count (not cancelled). */
  total: number;
  completed: number;
  /** Today only: where the "Now" line goes (before this row; rows.length = after the last). */
  nowAt: number | null;
}

/**
 * One day of the schedule. `cancelled` is the Cancelled view (null when it could not be read: the day then shows
 * without cancellations rather than failing).
 */
export function scheduleFor(
  upcoming: PartnerAppointment[],
  cancelled: PartnerAppointment[] | null,
  day: string,
  now: Date,
): ScheduleDay {
  const on = (a: PartnerAppointment) => istDay(a.startsAt) === day;
  const live = upcoming.filter(on);
  const rows = [...live, ...(cancelled ?? []).filter(on)].sort(
    (a, b) => a.startsAt.localeCompare(b.startsAt) || a.reference.localeCompare(b.reference),
  );
  let nowAt: number | null = null;
  if (day === istDay(now)) {
    const i = rows.findIndex((a) => new Date(a.startsAt).getTime() > now.getTime());
    nowAt = i === -1 ? rows.length : i;
  }
  return {
    day,
    rows,
    total: live.length,
    completed: live.filter((a) => a.status === "completed").length,
    nowAt,
  };
}

/** The next visit to show in the hero: someone already here first, then the next booked one still ahead. */
export function nextVisit(upcoming: PartnerAppointment[], now: Date): PartnerAppointment | null {
  const t = now.getTime();
  const sorted = [...upcoming].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return (
    sorted.find((a) => a.status === "checked_in" && istDay(a.startsAt) === istDay(now)) ??
    sorted.find((a) => a.status === "confirmed" && new Date(a.endsAt).getTime() > t) ??
    null
  );
}

/**
 * Visits on the same weekday last week (the Past view never holds cancelled visits). null when the Past view
 * could not be read or was cut short, so no comparison is claimed from partial data.
 */
export function sameDayLastWeek(
  past: { rows: PartnerAppointment[]; truncated: boolean } | null,
  today: string,
): number | null {
  if (!past || past.truncated) return null;
  const day = addDays(today, -7);
  return past.rows.filter((a) => istDay(a.startsAt) === day).length;
}

export interface FeesWeek {
  weekStart: string;
  totalPaise: number;
  visits: number;
  /** Monday … Sunday: fees of completed visits that day; null for days still ahead. */
  daily: (number | null)[];
  /** Last week, Monday up to the same weekday; null when the Past view could not be read or was cut short. */
  lastWeekPaise: number | null;
}

/**
 * Fees of completed visits this IST week (Past view for earlier days, the Upcoming view for today). OF1: a clinic counts
 * what patients paid at the desk ("toPayPaise"); a doctor keeps the full fee, because HCQ repays the clinic.
 */
export function feesThisWeek(
  past: { rows: PartnerAppointment[]; truncated: boolean } | null,
  upcoming: PartnerAppointment[],
  now: Date,
  key: "feePaise" | "toPayPaise" = "feePaise",
): FeesWeek {
  const today = istDay(now);
  const monday = weekStartOf(today);
  const done = [
    ...(past?.rows ?? []),
    ...upcoming.filter((a) => istDay(a.startsAt) === today),
  ].filter((a) => a.status === "completed");
  const sumOn = (day: string) =>
    done.filter((a) => istDay(a.startsAt) === day).reduce((n, a) => n + a[key], 0);
  const daily = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    return day > today ? null : sumOn(day);
  });
  const thisWeek = done.filter((a) => {
    const d = istDay(a.startsAt);
    return d >= monday && d <= today;
  });
  const lastMonday = addDays(monday, -7);
  const lastSame = addDays(today, -7);
  const lastWeekPaise =
    !past || past.truncated
      ? null
      : past.rows
          .filter((a) => {
            const d = istDay(a.startsAt);
            return a.status === "completed" && d >= lastMonday && d <= lastSame;
          })
          .reduce((n, a) => n + a[key], 0);
  return {
    weekStart: monday,
    totalPaise: thisWeek.reduce((n, a) => n + a[key], 0),
    visits: thisWeek.length,
    daily,
    lastWeekPaise,
  };
}

/** Whole-number percent change, or null when there is nothing to compare with. */
export function percentChange(now: number, before: number | null): number | null {
  if (before === null || before === 0) return null;
  return Math.round(((now - before) / before) * 100);
}

/** Visits in the next 7 days per clinic (or doctor) reference. */
export function countByReference(
  rows: PartnerAppointment[],
  key: "clinicReference" | "doctorReference",
): Map<string, number> {
  const m = new Map<string, number>();
  for (const a of rows) {
    const k = a[key];
    if (k) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

/** IST hour (0-23) of a moment. */
export function istHour(iso: string | Date): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: IST, hour: "2-digit", hourCycle: "h23" }).format(
      typeof iso === "string" ? new Date(iso) : iso,
    ),
  );
}

export interface HourGrid {
  /** Today only: visits in hours already gone, folded into one row (null on other days or before the day starts). */
  earlier: PartnerAppointment[] | null;
  /** One row per hour still to show, empty hours included, like a day in a calendar. */
  hours: { hour: number; rows: PartnerAppointment[] }[];
  /** Today: the hour holding the "Now" line; -1 = before the first hour shown. null on other days. */
  nowHour: number | null;
}

/**
 * A day as calendar hours: 8 AM to 8 PM, stretched to fit any visit outside them. On today, hours before the current
 * one fold into `earlier`.
 */
export function hourGrid(day: ScheduleDay, now: Date, from = 8, to = 20): HourGrid {
  const hours = day.rows.map((a) => istHour(a.startsAt));
  const start = Math.min(from, ...hours);
  let end = Math.max(to, ...hours);
  const isToday = day.nowAt !== null;
  let first = start;
  let earlier: PartnerAppointment[] | null = null;
  let nowHour: number | null = null;
  if (isToday) {
    const h = istHour(now);
    if (h < start) nowHour = -1;
    else {
      nowHour = h;
      end = Math.max(end, h);
      if (h > start) earlier = day.rows.filter((a) => istHour(a.startsAt) < h);
      first = h;
    }
  }
  return {
    earlier,
    nowHour,
    hours: Array.from({ length: end - first + 1 }, (_, i) => first + i).map((hour) => ({
      hour,
      rows: day.rows.filter((a) => istHour(a.startsAt) === hour),
    })),
  };
}

/** One line of the doctor's Updates: a booking notice, or HCQ's answer to a profile change request. */
export type DoctorUpdate =
  | { source: "notice"; id: string; at: string; unread: boolean; notice: WorkspaceNotice }
  | { source: "hcq"; id: string; at: string; unread: false; change: UpdateChange };

/** UI-R2: a change request with HCQ, from either side (doctor credentials or clinic details). */
export interface UpdateChange {
  id: string;
  kind: string;
  status: DoctorChange["status"];
  decisionReason: string | null;
  requestedAt?: string | null;
  decidedAt?: string | null;
}

/**
 * Booking notices and HCQ's decisions (or a request still with HCQ), newest first. Changes without a date are
 * left out rather than guessed.
 */
export function doctorUpdates(
  notices: WorkspaceNotice[],
  changes: UpdateChange[],
  limit = 8,
): DoctorUpdate[] {
  const items: DoctorUpdate[] = [
    ...notices
      .filter((n) => n.createdAt)
      .map((n): DoctorUpdate => ({
        source: "notice",
        id: n.id,
        at: n.createdAt,
        unread: n.unread,
        notice: n,
      })),
    ...changes.flatMap((c): DoctorUpdate[] => {
      const at =
        c.status === "approved" || c.status === "rejected"
          ? c.decidedAt
          : c.status === "pending"
            ? c.requestedAt
            : null;
      return at ? [{ source: "hcq", id: `change-${c.id}`, at, unread: false, change: c }] : [];
    }),
  ];
  return items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, limit);
}

/**
 * The phone agenda (owner mockup): who is here now, then the "Now" line, then visits still to come in time
 * order, then the finished ones (done, no-show, cancelled, and booked ones whose time has passed), latest
 * first. Not today: everything in time order, no line.
 */
export function agendaOrder(
  day: ScheduleDay,
  now: Date,
): {
  here: PartnerAppointment[];
  ahead: PartnerAppointment[];
  done: PartnerAppointment[];
  today: boolean;
} {
  const today = day.nowAt !== null;
  if (!today) return { here: [], ahead: day.rows, done: [], today };
  const here = day.rows.filter((a) => a.status === "checked_in");
  const ahead = day.rows.filter((a) => a.status === "confirmed" && new Date(a.startsAt) > now);
  const done = day.rows
    .filter((a) => !here.includes(a) && !ahead.includes(a))
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  return { here, ahead, done, today };
}
