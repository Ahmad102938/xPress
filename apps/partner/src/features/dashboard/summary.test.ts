import { describe, expect, it } from "vitest";
import type { PartnerAppointment } from "@/features/appointments/data";
import type { ClinicProfileData } from "@/features/clinic-team/data";
import type { PartnerLink } from "@/features/links/data";
import type { ClinicTimings, LinkPlace } from "@/features/timings/data";
import type { HoursVM } from "@/portal/data";
import type { DoctorProfileData } from "@/features/doctor-profile/data";
import type { DoctorTimings } from "@/features/timings/data";
import {
  agendaOrder,
  doctorUpdates,
  hourGrid,
  countByReference,
  dayPart,
  feesThisWeek,
  nextVisit,
  percentChange,
  sameDayLastWeek,
  scheduleFor,
  weekStartOf,
  doctorNeeds,
  istWeekday,
  summariseClinics,
  needsYou,
  settle,
  summariseDoctors,
  summariseVisits,
  todayHours,
  type DoctorsSummary,
  type Settled,
  type TodaySummary,
} from "./summary";

// 26 Dec 2026, 11:30 IST (a Saturday).
const NOW = new Date("2026-12-26T06:00:00Z");

const visit = (
  id: string,
  startsAt: string,
  status: PartnerAppointment["status"] = "confirmed",
  attention = false,
): PartnerAppointment => ({
  id,
  reference: `APT-${id}`,
  patientName: `Test Patient ${id}`,
  patientPhone: null,
  doctorName: "Dr Test",
  clinicName: "Test Clinic",
  startsAt,
  endsAt: new Date(new Date(startsAt).getTime() + 30 * 60000).toISOString(),
  feePaise: 50000,
  discountPaise: 0,
  toPayPaise: 50000,
  status,
  cancelledSide: null,
  cancelCode: null,
  needsAttention: attention,
  can: { checkIn: false, complete: false, noShow: false, cancel: false, correct: false },
});

describe("summariseVisits (§10.5-6)", () => {
  const rows = [
    visit("A", "2026-12-26T03:30:00Z", "completed"), // 09:00 IST
    visit("B", "2026-12-26T05:00:00Z", "checked_in"), // 10:30 IST, already started
    visit("C", "2026-12-26T04:00:00Z", "no_show"),
    visit("D", "2026-12-26T08:00:00Z"), // 13:30 IST, ahead
    visit("E", "2026-12-26T18:45:00Z"), // 00:15 IST on the 27th
    visit("F", "2026-12-29T05:00:00Z", "confirmed", true),
  ];
  const s = summariseVisits(rows, NOW, false);
  it("counts today by IST date, including completed and no-show", () => {
    expect(s.today).toBe("2026-12-26");
    expect(s.counts).toEqual({ total: 4, checkedIn: 1, completed: 1, noShow: 1 });
  });
  it("lists arrived patients first, then booked visits still ahead, soonest first", () => {
    expect(s.next.map((a) => a.id)).toEqual(["B", "D", "E", "F"]);
  });
  it("puts a just-after-midnight IST visit on the next day's bar", () => {
    expect(s.week[0]).toEqual({ day: "2026-12-26", count: 4 });
    expect(s.week[1]).toEqual({ day: "2026-12-27", count: 1 });
    expect(s.week[3]).toEqual({ day: "2026-12-29", count: 1 });
    expect(s.weekTotal).toBe(6);
    expect(s.attention).toBe(1);
  });
});

const link = (
  id: string,
  state: PartnerLink["state"],
  extra: Partial<PartnerLink> = {},
): PartnerLink => ({
  id,
  state,
  sentByUs: false,
  other: { reference: `DOC-${id}`, name: `Dr ${id}`, detail: "General physician" },
  requestedAt: "2026-12-01T00:00:00Z",
  endedAt: null,
  endedSide: null,
  endReason: null,
  decisionReason: null,
  bookable: true,
  canTakeBookings: false,
  ...extra,
});
const version = {
  id: "v",
  week: {},
  slotMinutes: 15,
  effectiveFrom: "2026-12-01",
  declineReason: null,
};
const place = (linkId: string, extra: Partial<LinkPlace> = {}): LinkPlace => ({
  linkId,
  live: true,
  clinic: { reference: "CLN-1", name: "Test Clinic" },
  doctor: { reference: `DOC-${linkId}`, name: `Dr ${linkId}`, speciality: "General physician" },
  clinicWeek: {},
  modeOffered: true,
  outsideClinicHours: false,
  leave: [],
  feePaise: 50000,
  feeOutsideLimits: false,
  visitsOff: false,
  current: version,
  upcoming: [],
  proposed: null,
  lastDeclined: null,
  ...extra,
});
const timings = (doctors: LinkPlace[]): ClinicTimings => ({
  clinicWeek: {},
  doctors,
  slotMinutesDefault: 15,
  maxIntervalsPerDay: 3,
  leadDays: 1,
});

describe("summariseDoctors (§10.1)", () => {
  it("names why each active doctor can't be booked, from timings first", () => {
    const s = summariseDoctors(
      [
        link("ready", "active", { canTakeBookings: true }),
        link("notimes", "active", { canTakeBookings: true }), // a fee but no timings: the database still says yes
        link("proposed", "active"),
        link("nofee", "active"),
        link("off", "active"),
        link("later", "active", { canTakeBookings: true }),
        link("mystery", "active"),
        link("asks", "pending_party"),
        link("mine", "pending_party", { sentByUs: true }),
        link("hcq", "pending_hcq"),
      ],
      timings([
        place("ready"),
        place("notimes", { current: null }),
        place("proposed", { current: null, proposed: version }),
        place("nofee", { feePaise: null }),
        place("off", { visitsOff: true }),
        place("later", { current: null, upcoming: [version] }),
        place("mystery"),
      ]),
    );
    const reason = (id: string) => s.rows.find((r) => r.linkId === id)?.reason;
    expect(reason("ready")).toBeNull();
    expect(reason("notimes")).toBe("noTimings");
    expect(reason("proposed")).toBe("waitingForDoctor");
    expect(reason("nofee")).toBe("noFee");
    expect(reason("off")).toBe("visitsOff");
    expect(reason("later")).toBe("startsLater");
    expect(reason("mystery")).toBe("other");
    expect(s).toMatchObject({ active: 7, waitingForYou: 1, waitingForHcq: 1 });
    expect(s.rows.at(-1)?.linkId).toBe("ready"); // doctors needing work come first
  });
});

const hours = (extra: Partial<HoursVM> = {}): HoursVM => ({
  weekly: [5].map((day) => ({
    day,
    open: true,
    from: "09:00",
    to: "18:00",
    breaks: [{ from: "13:00", to: "14:00" }],
  })),
  specialDays: [],
  temporarilyClosed: { on: false, from: null, to: null, note: "" },
  ...extra,
});

describe("todayHours (§10.7)", () => {
  it("uses the IST weekday (Saturday = 5)", () => {
    expect(istWeekday(NOW)).toBe(5);
    expect(todayHours(hours(), NOW)).toMatchObject({ kind: "open", from: "09:00", to: "18:00" });
  });
  it("a special day beats the week; a temporary closure beats both", () => {
    const special = {
      id: "s",
      date: "2026-12-26",
      note: "Festival",
      closed: true,
      from: null,
      to: null,
    };
    expect(todayHours(hours({ specialDays: [special] }), NOW)).toEqual({
      kind: "closed",
      note: "Festival",
    });
    expect(
      todayHours(
        hours({
          specialDays: [special],
          temporarilyClosed: { on: true, from: "2026-12-20", to: null, note: "" },
        }),
        NOW,
      ),
    ).toEqual({ kind: "closedTemporarily" });
  });
  it("a closed weekday reads as closed", () => {
    expect(todayHours(hours({ weekly: [] }), NOW)).toEqual({ kind: "closed", note: null });
  });
});

describe("needsYou (§5, §10.3)", () => {
  const ok = <T>(data: T): Settled<T> => ({ ok: true, data });
  const profile = (extra: Partial<ClinicProfileData> = {}) =>
    ok({
      lifecycle: { state: "open", pausedSide: null, pauseReason: null, closeReason: null },
      licence: {
        number: null,
        authority: null,
        expiresOn: null,
        verifiedOn: null,
        status: "valid",
      },
      review: { state: "approved", reason: null, missing: [] },
      changes: [],
      ...extra,
    } as ClinicProfileData);
  const visits = (attention: number) => ok({ attention, truncated: false } as TodaySummary);
  const doctors = (d: Partial<DoctorsSummary>) =>
    ok({ active: 0, waitingForYou: 0, waitingForHcq: 0, rows: [], ...d });

  it("orders items by urgency and links each to the page that fixes it", () => {
    const { items, complete } = needsYou({
      profile: profile({
        lifecycle: { state: "paused", pausedSide: "hcq", pauseReason: null, closeReason: null },
        licence: {
          number: null,
          authority: null,
          expiresOn: null,
          verifiedOn: null,
          status: "due_soon",
        },
      }),
      visits: visits(2),
      doctors: doctors({
        waitingForYou: 1,
        rows: [
          { linkId: "a", name: "Dr A", speciality: null, feePaise: null, reason: "noTimings" },
          { linkId: "b", name: "Dr B", speciality: null, feePaise: null, reason: "startsLater" },
        ],
      }),
      transfer: {
        id: "t",
        toName: null,
        mine: false,
        oldOwnerStays: true,
        expiresAt: "",
        agreementVersion: null,
        listingVersion: null,
      },
    });
    expect(items.map((i) => i.kind)).toEqual([
      "clinicPaused",
      "ownerTransfer",
      "visitsAttention",
      "licenceDueSoon",
      "doctorRequests",
      "doctorNotBookable",
    ]);
    expect(items.find((i) => i.kind === "ownerTransfer")?.segment).toBe("clinic/team");
    expect(items.find((i) => i.kind === "doctorNotBookable")).toMatchObject({
      name: "Dr A",
      segment: "clinic/schedule",
    });
    expect(complete).toBe(true);
  });

  it("asks for the offer visits still to be marked, on the Past list (OF1)", () => {
    const { items } = needsYou({
      profile: profile(),
      visits: visits(0),
      doctors: doctors({}),
      transfer: null,
      unmarked: { visits: 2, offersPaise: 20000, firstDeadline: "2026-12-30T05:00:00Z" },
    });
    expect(items).toEqual([
      { kind: "offersUnmarked", segment: "clinic/appointments?view=past", count: 2 },
    ]);
  });

  it("never claims All set when a read it depends on failed", () => {
    const r = needsYou({
      profile: profile(),
      visits: { ok: false },
      doctors: doctors({}),
      transfer: null,
    });
    expect(r).toEqual({ items: [], complete: false });
    expect(
      needsYou({ profile: profile(), visits: visits(0), doctors: doctors({}), transfer: null }),
    ).toEqual({
      items: [],
      complete: true,
    });
  });
});

describe("settle", () => {
  it("turns a throw or a null into a failure", async () => {
    expect(await settle(async () => 1)).toEqual({ ok: true, data: 1 });
    expect(await settle(async () => null)).toEqual({ ok: false });
    expect(await settle(async () => Promise.reject(new Error("x")))).toEqual({ ok: false });
  });
});

describe("D2: a doctor's clinics and needs", () => {
  const ok = <T>(data: T): Settled<T> => ({ ok: true, data });
  const doctorTimings = (clinics: LinkPlace[]): DoctorTimings =>
    ({
      consultMode: "both",
      clinics,
      leave: [],
      online: { current: null },
    }) as unknown as DoctorTimings;

  it("names clinics by the clinic, with the same readiness reasons", () => {
    const s = summariseClinics(
      [link("a", "active"), link("b", "active", { canTakeBookings: true })],
      doctorTimings([
        place("a", {
          current: null,
          proposed: version,
          clinic: { reference: "CLN-A", name: "Clinic A" },
        }),
        place("b", { clinic: { reference: "CLN-B", name: "Clinic B" } }),
      ]),
    );
    expect(s.rows.map((r) => [r.name, r.reason])).toEqual([
      ["Clinic A", "waitingForDoctor"],
      ["Clinic B", null],
    ]);
  });

  it("orders verification, visits, requests, proposals, clinics, agreement", () => {
    const profile = ok({
      verification: { state: "expired", validUntil: null, revokeReason: null },
      agreementUploadedOn: null,
      changes: [],
    } as unknown as DoctorProfileData);
    const { items, complete } = doctorNeeds({
      profile,
      visits: ok({ attention: 1, truncated: false } as TodaySummary),
      clinics: ok({
        active: 2,
        waitingForYou: 1,
        waitingForHcq: 0,
        rows: [
          {
            linkId: "a",
            name: "Clinic A",
            speciality: null,
            feePaise: null,
            reason: "waitingForDoctor",
          },
          { linkId: "b", name: "Clinic B", speciality: null, feePaise: null, reason: "noFee" },
        ],
      }),
    });
    expect(items.map((i) => i.kind)).toEqual([
      "verification",
      "visitsAttention",
      "clinicRequests",
      "timingsProposed",
      "clinicNotBookable",
      "agreement",
    ]);
    expect(items.find((i) => i.kind === "clinicNotBookable")).toMatchObject({
      name: "Clinic B",
      segment: "doctor/availability",
    });
    expect(complete).toBe(true);
  });

  it("a verified doctor with an agreement and nothing waiting is All set; a failed read is not", () => {
    const profile = ok({
      verification: { state: "verified", validUntil: "2027-06-01", revokeReason: null },
      agreementUploadedOn: "2026-12-01",
      changes: [],
    } as unknown as DoctorProfileData);
    const visits = ok({ attention: 0, truncated: false } as TodaySummary);
    const clinics = ok({ active: 0, waitingForYou: 0, waitingForHcq: 0, rows: [] });
    expect(doctorNeeds({ profile, visits, clinics })).toEqual({ items: [], complete: true });
    expect(doctorNeeds({ profile, visits, clinics: { ok: false } }).complete).toBe(false);
  });
});

describe("D2 redesign helpers", () => {
  it("greets by the IST time of day", () => {
    expect(dayPart(new Date("2026-12-26T03:00:00Z"))).toBe("morning"); // 08:30 IST
    expect(dayPart(new Date("2026-12-26T08:00:00Z"))).toBe("afternoon"); // 13:30 IST
    expect(dayPart(new Date("2026-12-26T12:00:00Z"))).toBe("evening"); // 17:30 IST
  });

  it("starts the week on Monday", () => {
    expect(weekStartOf("2026-12-26")).toBe("2026-12-21");
    expect(weekStartOf("2026-12-21")).toBe("2026-12-21");
    expect(weekStartOf("2026-12-27")).toBe("2026-12-21");
  });

  it("lays out a day with cancelled visits, counts only live ones, and places the Now line", () => {
    const up = [
      visit("A", "2026-12-26T03:30:00Z", "completed"),
      visit("B", "2026-12-26T08:00:00Z"),
      visit("T", "2026-12-27T04:00:00Z"),
    ];
    const cancelled = [visit("X", "2026-12-26T05:00:00Z", "cancelled")];
    const d = scheduleFor(up, cancelled, "2026-12-26", NOW);
    expect(d.rows.map((r) => r.id)).toEqual(["A", "X", "B"]);
    expect([d.total, d.completed, d.nowAt]).toEqual([2, 1, 2]);
    const tomorrow = scheduleFor(up, null, "2026-12-27", NOW);
    expect([tomorrow.rows.length, tomorrow.nowAt]).toEqual([1, null]);
  });

  it("puts someone already here first, then the next booked visit", () => {
    const up = [
      visit("B", "2026-12-26T08:00:00Z"),
      visit("H", "2026-12-26T05:30:00Z", "checked_in"),
    ];
    expect(nextVisit(up, NOW)?.id).toBe("H");
    expect(nextVisit([visit("B", "2026-12-26T08:00:00Z")], NOW)?.id).toBe("B");
    expect(nextVisit([visit("A", "2026-12-26T03:30:00Z", "completed")], NOW)).toBeNull();
  });

  it("compares with last week only from a full Past view", () => {
    const rows = [
      visit("P", "2026-12-19T05:00:00Z", "completed"),
      visit("Q", "2026-12-19T06:00:00Z", "no_show"),
    ];
    expect(sameDayLastWeek({ rows, truncated: false }, "2026-12-26")).toBe(2);
    expect(sameDayLastWeek({ rows, truncated: true }, "2026-12-26")).toBeNull();
    expect(sameDayLastWeek(null, "2026-12-26")).toBeNull();
  });

  it("sums completed fees this week, by day, against last week to the same weekday", () => {
    const past = {
      truncated: false,
      rows: [
        visit("M", "2026-12-21T05:00:00Z", "completed"), // Mon this week
        visit("N", "2026-12-22T05:00:00Z", "no_show"), // not completed
        visit("L", "2026-12-15T05:00:00Z", "completed"), // Tue last week
        visit("Z", "2026-12-20T05:00:00Z", "completed"), // Sun last week: after the same weekday
      ],
    };
    const up = [
      visit("A", "2026-12-26T03:30:00Z", "completed"),
      visit("B", "2026-12-26T08:00:00Z"),
    ];
    const f = feesThisWeek(past, up, NOW);
    expect(f.weekStart).toBe("2026-12-21");
    expect([f.totalPaise, f.visits, f.lastWeekPaise]).toEqual([100000, 2, 50000]);
    expect(f.daily).toEqual([50000, 0, 0, 0, 0, 50000, null]);
    expect(feesThisWeek(null, up, NOW).lastWeekPaise).toBeNull();
    // OF1: a clinic counts what patients paid at the desk; the doctor's figure keeps the full fee.
    const reduced = up.map((a) => ({ ...a, discountPaise: 10000, toPayPaise: 40000 }));
    expect(feesThisWeek(null, reduced, NOW, "toPayPaise").totalPaise).toBe(40000);
    expect(feesThisWeek(null, reduced, NOW).totalPaise).toBe(50000);
    expect(percentChange(100000, 50000)).toBe(100);
    expect(percentChange(5, 0)).toBeNull();
  });

  it("counts visits per clinic reference", () => {
    const a = { ...visit("A", "2026-12-26T08:00:00Z"), clinicReference: "CLN-A" };
    const b = { ...visit("B", "2026-12-27T08:00:00Z"), clinicReference: "CLN-A" };
    expect(
      countByReference([a, b, visit("C", "2026-12-27T09:00:00Z")], "clinicReference").get("CLN-A"),
    ).toBe(2);
  });
});

describe("hourGrid: the schedule as calendar hours", () => {
  const up = [
    visit("A", "2026-12-26T03:30:00Z", "completed"), // 09:00 IST
    visit("B", "2026-12-26T08:00:00Z"), // 13:30 IST
    visit("L", "2026-12-26T15:00:00Z"), // 20:30 IST
  ];
  it("folds the hours before now and keeps empty hours after it", () => {
    const g = hourGrid(scheduleFor(up, null, "2026-12-26", NOW), NOW); // now 11:30 IST
    expect(g.earlier?.map((a) => a.id)).toEqual(["A"]);
    expect(g.nowHour).toBe(11);
    expect(g.hours.map((h) => h.hour)).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    expect(g.hours.find((h) => h.hour === 13)?.rows.map((a) => a.id)).toEqual(["B"]);
    expect(g.hours.find((h) => h.hour === 12)?.rows).toEqual([]);
  });
  it("before the day starts, shows every hour with the Now line on top", () => {
    const early = new Date("2026-12-25T19:00:00Z"); // 00:30 IST on the 26th
    const g = hourGrid(scheduleFor(up, null, "2026-12-26", early), early);
    expect([g.earlier, g.nowHour, g.hours[0]?.hour, g.hours.at(-1)?.hour]).toEqual([
      null,
      -1,
      8,
      20,
    ]);
  });
  it("other days never fold, and stretch for a visit outside 8 to 8", () => {
    const late = [visit("N", "2026-12-27T16:30:00Z")]; // 22:00 IST
    const g = hourGrid(scheduleFor(late, null, "2026-12-27", NOW), NOW);
    expect([g.earlier, g.nowHour, g.hours[0]?.hour, g.hours.at(-1)?.hour]).toEqual([
      null,
      null,
      8,
      22,
    ]);
  });
});

describe("doctorUpdates: bookings and HCQ in one feed", () => {
  const notice = (id: string, createdAt: string, unread = true) => ({
    id,
    kind: "appointment_booked" as const,
    createdAt,
    unread,
    reference: "APT-ABCDEFGH",
    startsAt: null,
  });
  const change = (
    id: string,
    status: "pending" | "approved" | "rejected" | "withdrawn",
    at: string | null,
  ) => ({
    id,
    kind: "name" as const,
    proposed: {},
    status,
    decisionReason: status === "rejected" ? "Name does not match the registration" : null,
    requestedAt: at,
    decidedAt: status === "approved" || status === "rejected" ? at : null,
  });
  it("orders newest first, keeps pending and decided changes, drops withdrawn and undated ones", () => {
    const u = doctorUpdates(
      [notice("n1", "2026-12-26T10:00:00Z"), notice("n2", "2026-12-24T10:00:00Z", false)],
      [
        change("a", "approved", "2026-12-25T10:00:00Z"),
        change("p", "pending", "2026-12-26T12:00:00Z"),
        change("w", "withdrawn", "2026-12-26T13:00:00Z"),
        change("x", "rejected", null),
      ],
    );
    expect(u.map((x) => x.id)).toEqual(["change-p", "n1", "change-a", "n2"]);
    expect(u.find((x) => x.id === "n1")?.unread).toBe(true);
    expect(doctorUpdates([notice("n1", "2026-12-26T10:00:00Z")], [], 0)).toEqual([]);
  });
});

describe("agendaOrder: the phone agenda", () => {
  const now = new Date("2026-12-26T12:45:00Z"); // 6:15 PM IST
  const rows = [
    visit("A", "2026-12-26T04:00:00Z", "completed"),
    visit("B", "2026-12-26T06:00:00Z", "no_show"),
    visit("C", "2026-12-26T07:30:00Z", "cancelled"),
    visit("D", "2026-12-26T12:30:00Z", "checked_in"),
    visit("E", "2026-12-26T12:00:00Z", "confirmed"), // booked, time passed
    visit("F", "2026-12-26T13:00:00Z", "confirmed"),
    visit("G", "2026-12-26T14:00:00Z", "confirmed"),
  ];
  const day = { day: "2026-12-26", rows, total: 6, completed: 1, nowAt: 5 };
  it("puts arrivals first, then what is ahead, then the rest latest first", () => {
    const a = agendaOrder(day, now);
    expect(a.here.map((x) => x.id)).toEqual(["D"]);
    expect(a.ahead.map((x) => x.id)).toEqual(["F", "G"]);
    expect(a.done.map((x) => x.id)).toEqual(["E", "C", "B", "A"]);
    expect(a.today).toBe(true);
  });
  it("keeps plain time order on another day", () => {
    const a = agendaOrder({ ...day, nowAt: null }, now);
    expect(a.ahead).toHaveLength(7);
    expect(a.here).toEqual([]);
    expect(a.today).toBe(false);
  });
});
