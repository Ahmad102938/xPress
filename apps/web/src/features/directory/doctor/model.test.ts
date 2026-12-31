import { describe, expect, it } from "vitest";
import {
  bookingClinics,
  dayOffset,
  doctorCity,
  faqs,
  firstChoice,
  nextTime,
  sectionIds,
  timeline,
  type DoctorEntry,
  type PlaceClinic,
} from "./model";

/** DP2: what the doctor page shows, from public fields only. Synthetic data. */
const NOW = new Date("2026-12-30T05:00:00Z"); // 10:30 AM IST
const entry = (more: Partial<DoctorEntry> = {}): DoctorEntry => ({
  reference: "DOC-ABCDEF",
  type: "doctor",
  name: "Dr Test",
  online_only: false,
  badge: "registered",
  ...more,
});
const week = { "3": [["10:00", "12:00"]] as [string, string][] };
const clinic = (ref: string, more: Partial<PlaceClinic> = {}): PlaceClinic => ({
  reference: `CLN-${ref}`,
  name: `Clinic ${ref}`,
  week,
  bookable: true,
  ...more,
});

describe("booking entry", () => {
  const states = [{ date: "2026-12-31", state: "closed" as const }];
  const times = {
    "CLN-AAAAAA": { starts: ["2026-12-30T04:30:00Z", "2026-12-30T10:00:00Z"], states },
    "CLN-BBBBBB": { starts: ["2026-12-30T06:00:00Z"], states: [] },
  };
  it("skips passed times and chooses the clinic with the soonest one", () => {
    const list = bookingClinics([clinic("AAAAAA"), clinic("BBBBBB")], {
      open: true,
      now: NOW,
      times,
    });
    expect(list.map(nextTime)).toEqual(["2026-12-30T10:00:00Z", "2026-12-30T06:00:00Z"]);
    expect(list[0]?.starts).toEqual(["2026-12-30T10:00:00Z"]);
    expect(list[0]?.states).toEqual(states);
    expect(firstChoice(list)?.reference).toBe("CLN-BBBBBB");
  });
  it("OF1: names an offer only at the clinics where it applies, and only while it runs", () => {
    const offer = (clinics: string[], ends_at: string) => ({
      reference: "OFR-ABCD23",
      kind: "automatic" as const,
      title_en: "Test 100 off",
      title_hi: "Test 100 off",
      first_visit_only: false,
      ends_at,
      clinics,
    });
    const at = (open: boolean, ends: string) =>
      bookingClinics([clinic("AAAAAA"), clinic("BBBBBB")], {
        open,
        now: NOW,
        times,
        offers: [offer(["CLN-BBBBBB"], ends)],
      }).map((c) => c.offer?.reference);
    expect(at(true, "2027-01-10T00:00:00Z")).toEqual([undefined, "OFR-ABCD23"]);
    expect(at(true, "2026-12-30T04:59:00Z")).toEqual([undefined, undefined]);
    expect(at(false, "2027-01-10T00:00:00Z")).toEqual([undefined, undefined]);
  });
  it("offers nothing while booking is closed, the clinic is closed or the database says no", () => {
    const actions = (open: boolean, more: Partial<PlaceClinic>) =>
      bookingClinics([clinic("AAAAAA", more)], { open, now: NOW, times })[0];
    expect(actions(false, {})).toMatchObject({ action: "booking_closed", starts: [], states: [] });
    expect(actions(true, { bookable: false })).toMatchObject({
      action: "not_taking",
      starts: [],
      states: [],
    });
    expect(actions(true, { closure: { starts_on: "2026-12-01" } })).toMatchObject({
      action: "clinic_closed",
      starts: [],
      states: [],
    });
    expect(firstChoice([])).toBeNull();
  });
});

describe("content from real fields", () => {
  it("lists work before study, each newest first, with present work on top", () => {
    const items = timeline({
      experience: [
        { role: "Old", place: "A", start_year: 2010, end_year: 2015 },
        { role: "Now", place: "B", start_year: 2016 },
      ],
      education: [
        { degree: "MBBS", institution: "C", start_year: 2003, end_year: 2009 },
        { degree: "MD", institution: "D", end_year: 2012 },
      ],
    });
    expect(items.map((i) => i.title)).toEqual(["Now", "Old", "MD", "MBBS"]);
    expect(items[0]?.to).toBeNull();
    expect(items[2]?.from).toBeNull();
  });
  it("asks only what it can answer", () => {
    expect(faqs(entry(), [])).toEqual([]);
    const all = faqs(entry({ languages: ["Hindi"], consult_mode: "both" }), [
      clinic("AAAAAA", { fee_paise: 50000, city: "Bhopal" }),
      clinic("BBBBBB"),
    ]);
    expect(all.map((q) => q.id)).toEqual(["where", "fee", "languages", "online"]);
    // The second clinic lists no fee, so the first one's is not stated for every visit.
    expect(all[1]).toMatchObject({ same: false, fees: [{ paise: 50000 }] });
    expect(all[3]).toMatchObject({ offers: true });
  });
  it("leaves out tabs without a section", () => {
    const some = { about: false, clinics: true, education: false, reviews: false, faqs: true };
    expect(sectionIds(some)).toEqual(["clinics", "faqs"]);
    // DP4: a Reviews tab only with an approved review.
    expect(sectionIds({ ...some, reviews: true })).toContain("reviews");
  });
  it("never names a city for an online-only doctor", () => {
    expect(doctorCity(entry({ online_only: true, city: "Bhopal" }))).toBeNull();
    expect(
      doctorCity(entry({ location: "clinics", clinic_cities: ["Indore"], city: "Bhopal" })),
    ).toBe("Indore");
  });
  it("counts days in IST, not UTC", () => {
    expect(dayOffset("2026-12-30T18:29:00Z", NOW)).toBe(0);
    expect(dayOffset("2026-12-30T18:31:00Z", NOW)).toBe(1);
  });
});
