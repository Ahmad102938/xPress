import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "../types";

const recorded: string[] = [];
vi.mock("./source-marker", () => ({ recordSource: (s: string) => recorded.push(s) }));

const { compositeData, isRealShop } = await import("./composite");
const { emptyData } = await import("./empty");

const ws = (over: Partial<Workspace>): Workspace => ({
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  type: "shop",
  doctorMode: null,
  consultMode: null,
  businessName: "Test Shop",
  reference: "SHP-ABCD23",
  state: "active",
  role: "owner",
  sample: false,
  ...over,
});

const real = {
  getShellSummary: vi.fn(async () => ({
    counts: { newRequests: 0, pendingDoctors: 0, consultationsToday: 0, appointmentUpdates: 0 },
    unreadNotifications: 2,
    listing: null,
  })),
  getDashboard: vi.fn(async () => ({ type: "shop" }) as never),
  getProfile: vi.fn(async () => ({ type: "shop" }) as never),
  getHours: vi.fn(async () => ({ weekly: [] }) as never),
  getDocuments: vi.fn(async () => ({ rows: [] }) as never),
  getNotifications: vi.fn(async () => []),
};

/** A stand-in sample source: every method answers "sample". */
const sampleLike = Object.fromEntries(
  Object.keys(emptyData).map((m) => [m, async () => ({ available: true, data: "sample" })]),
) as unknown as typeof emptyData;

beforeEach(() => {
  recorded.length = 0;
  vi.clearAllMocks();
});

describe("composite source (§14.1)", () => {
  it("a real shop reads the six P1 methods from the database and records real", async () => {
    const data = compositeData(null, emptyData, real);
    const shop = ws({});
    expect((await data.getShellSummary(shop)).unreadNotifications).toBe(2);
    for (const m of [
      "getDashboard",
      "getProfile",
      "getHours",
      "getDocuments",
      "getNotifications",
    ] as const) {
      expect(await data[m](shop)).toMatchObject({ available: true });
      expect(real[m]).toHaveBeenCalledWith(shop);
    }
    expect(new Set(recorded)).toEqual(new Set(["real"]));
  });
  it("a real shop's other pages read the empty source, even where samples exist (C1)", async () => {
    const data = compositeData(sampleLike, emptyData, real);
    expect(await data.getRequests(ws({}))).toEqual({ available: false });
    expect(await data.getEarnings(ws({}))).toEqual({ available: false });
    expect(recorded).toEqual(["empty", "empty"]);
  });
  it("a real clinic or doctor never reads samples; a sample workspace does (C1)", async () => {
    const data = compositeData(sampleLike, emptyData, real);
    for (const w of [ws({ type: "clinic" }), ws({ type: "doctor" })]) {
      expect(await data.getDashboard(w)).toEqual({ available: false });
      expect(await data.getProfile(w)).toEqual({ available: false });
    }
    expect(
      await data.getDashboard(ws({ sample: true, id: "sample-clinic", type: "clinic" })),
    ).toEqual({
      available: true,
      data: "sample",
    });
    expect(recorded).toEqual(["empty", "empty", "empty", "empty", "sample"]);
  });
  it("a real clinic or doctor: the bell and Appointments badge count unread booking notices (C7b-2)", async () => {
    const counts = vi.fn(async () => ({ unread: 3, appointmentUpdates: 2 }));
    const data = compositeData(null, emptyData, real, counts);
    for (const w of [ws({ type: "clinic" }), ws({ type: "doctor" })]) {
      const s = await data.getShellSummary(w);
      expect(s.unreadNotifications).toBe(3);
      expect(s.counts.appointmentUpdates).toBe(2);
    }
    expect(counts).toHaveBeenCalledTimes(2);
  });
  it("notice counts are never read for shops or samples, and a failed read shows zero", async () => {
    const counts = vi.fn(async () => {
      throw new Error("db down");
    });
    const data = compositeData(sampleLike, emptyData, real, counts);
    await data.getShellSummary(ws({ sample: true, id: "sample-clinic", type: "clinic" }));
    expect(counts).not.toHaveBeenCalled();
    const s = await data.getShellSummary(ws({ type: "clinic" }));
    expect(s.unreadNotifications).toBe(0);
    expect(s.counts.appointmentUpdates).toBe(0);
  });
  it.each([
    ["a sample shop", ws({ sample: true, id: "sample-shop" })],
    ["a real clinic", ws({ type: "clinic" })],
    ["a real doctor", ws({ type: "doctor" })],
  ])("%s never touches the database", async (_name, w) => {
    const data = compositeData(null, emptyData, real);
    expect(isRealShop(w)).toBe(false);
    await data.getDashboard(w);
    await data.getShellSummary(w);
    expect(real.getDashboard).not.toHaveBeenCalled();
    expect(real.getShellSummary).not.toHaveBeenCalled();
    expect(recorded).toEqual(["empty", "empty"]);
  });
});
