// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PatientAppointment } from "@/features/appointments/data";
import { fixturesAllowed, getHomeSource } from "./get-source";
import { realSource, upNextFrom } from "./real";

const upcoming = vi.hoisted(() => ({ list: [] as unknown[] | null }));
vi.mock("@acurexpress/db/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/features/appointments/data", () => ({ loadAppointments: async () => upcoming.list }));

const ctx = { firstName: "Test", hasPhone: true, hasAddress: false, place: null, searchParams: {} };

afterEach(() => vi.unstubAllEnvs());

describe("fixture provider production lock", () => {
  it("is impossible in production, even with the flag set", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PATIENT_HOME_FIXTURES", "1");
    expect(fixturesAllowed(process.env)).toBe(false);
    expect((await getHomeSource()).name).toBe("real");
  });

  it("is off in development without the flag", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("PATIENT_HOME_FIXTURES", "");
    expect((await getHomeSource()).name).toBe("real");
  });

  it("needs exactly '1'", () => {
    expect(fixturesAllowed({ NODE_ENV: "development", PATIENT_HOME_FIXTURES: "true" })).toBe(false);
  });

  it("is used in development with the flag", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("PATIENT_HOME_FIXTURES", "1");
    expect((await getHomeSource()).name).toBe("dev-fixtures");
  });
});

describe("real source", () => {
  it("returns empties where no table exists and labelled sample data for Near you", async () => {
    upcoming.list = [];
    expect(await realSource.upNext(ctx)).toBeNull();
    expect(await realSource.attention(ctx)).toEqual([]);
    expect(await realSource.yourDoctors(ctx)).toEqual([]);
    expect(await realSource.unfinishedBooking(ctx)).toBeNull();
    expect((await realSource.nearYou(ctx)).sample).toBe(true);
  });

  it("ignores the fixture switches", async () => {
    upcoming.list = null;
    await expect(
      realSource.upNext({ ...ctx, searchParams: { __fixture_fail: "up_next" } }),
    ).resolves.toBeNull();
  });
});

describe("dev fixtures", () => {
  it("can force one section to fail", async () => {
    const { devFixtureSource } = await import("./dev-fixtures");
    await expect(
      devFixtureSource.yourDoctors({ ...ctx, searchParams: { __fixture_fail: "your_doctors" } }),
    ).rejects.toThrow();
    await expect(
      devFixtureSource.upNext({ ...ctx, searchParams: { __fixture_fail: "your_doctors" } }),
    ).resolves.not.toBeNull();
  });

  it("uses only visibly fake names and no condition, medicine or diagnosis fields", async () => {
    const { devFixtureSource } = await import("./dev-fixtures");
    const doctors = await devFixtureSource.yourDoctors(ctx);
    for (const doctor of doctors) expect(doctor.name).toMatch(/Test|Demo|Example/);
    const json = JSON.stringify([
      await devFixtureSource.upNext(ctx),
      await devFixtureSource.attention(ctx),
    ]);
    expect(json).not.toMatch(/condition|diagnos|medicine|symptom/i);
  });
});

describe("upNextFrom (BP0a B1-H)", () => {
  const visit = (over: Partial<PatientAppointment>): PatientAppointment => ({
    id: "a1",
    reference: "APT-AAAAAAAA",
    patientName: "Test Patient",
    doctor: { reference: "DOC-AAAAAA", name: "Dr Test", speciality: "Paediatrics" },
    clinic: { reference: "CLN-AAAAAA", name: "Test Clinic", address: "" },
    startsAt: "2027-01-02T05:00:00Z",
    endsAt: "2027-01-02T05:30:00Z",
    feePaise: 50000,
    discountPaise: 0,
    toPayPaise: 50000,
    offer: null,
    status: "confirmed",
    cancelledSide: null,
    cancelCode: null,
    canCancel: true,
    canReschedule: true,
    ...over,
  });

  it("shows the earliest live visit, with the doctor's own speciality and no patient details", () => {
    const next = upNextFrom([
      visit({ id: "later", startsAt: "2027-01-05T05:00:00Z" }),
      visit({ id: "gone", startsAt: "2027-01-01T05:00:00Z", status: "cancelled" }),
      visit({ id: "soon" }),
    ]);
    expect(next).toMatchObject({
      bookingId: "soon",
      specialityText: "Paediatrics",
      clinicName: "Test Clinic",
      mode: "clinic",
    });
    expect(JSON.stringify(next)).not.toContain("Test Patient");
  });

  it("PA1: links Get directions to Google Maps by the clinic's address, and Change time only when allowed", () => {
    const next = upNextFrom([
      visit({ clinic: { reference: "CLN-AAAAAA", name: "C", address: "1 Road, Jamui, 811314" } }),
    ]);
    expect(next?.directionsHref).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=1%20Road%2C%20Jamui%2C%20811314",
    );
    expect(next?.changeHref).toBe("/book/CLN-AAAAAA/DOC-AAAAAA?change=a1");
    const fixed = upNextFrom([visit({ canReschedule: false })]);
    expect(fixed?.directionsHref).toBeUndefined();
    expect(fixed?.changeHref).toBeUndefined();
  });

  it("is null without a live visit or when the read failed", () => {
    expect(upNextFrom([visit({ status: "cancelled" })])).toBeNull();
    expect(upNextFrom(null)).toBeNull();
  });

  it("the real source reads the upcoming visits", async () => {
    upcoming.list = [visit({})];
    expect(
      (
        await realSource.upNext({
          firstName: null,
          hasPhone: false,
          hasAddress: false,
          place: null,
          searchParams: {},
        })
      )?.bookingId,
    ).toBe("a1");
  });
});
