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
  businessName: "Test Shop",
  reference: "SHP-ABCD23",
  state: "active",
  role: "owner",
  sample: false,
  ...over,
});

const real = {
  getShellSummary: vi.fn(async () => ({
    counts: { newRequests: 0, pendingDoctors: 0, consultationsToday: 0 },
    unreadNotifications: 2,
    listing: null,
  })),
  getDashboard: vi.fn(async () => ({ type: "shop" }) as never),
  getProfile: vi.fn(async () => ({ type: "shop" }) as never),
  getHours: vi.fn(async () => ({ weekly: [] }) as never),
  getDocuments: vi.fn(async () => ({ rows: [] }) as never),
  getNotifications: vi.fn(async () => []),
};

beforeEach(() => {
  recorded.length = 0;
  vi.clearAllMocks();
});

describe("composite source (§14.1)", () => {
  it("a real shop reads the six P1 methods from the database and records real", async () => {
    const data = compositeData(emptyData, "empty", real);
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
  it("a real shop's other pages keep the Seed 1 source and record it", async () => {
    const data = compositeData(emptyData, "sample", real);
    expect(await data.getRequests(ws({}))).toEqual({ available: false });
    expect(await data.getEarnings(ws({}))).toEqual({ available: false });
    expect(recorded).toEqual(["sample", "sample"]);
  });
  it.each([
    ["a sample shop", ws({ sample: true, id: "sample-shop" })],
    ["a real clinic", ws({ type: "clinic" })],
    ["a real doctor", ws({ type: "doctor" })],
  ])("%s never touches the database", async (_name, w) => {
    const data = compositeData(emptyData, "empty", real);
    expect(isRealShop(w)).toBe(false);
    await data.getDashboard(w);
    await data.getShellSummary(w);
    expect(real.getDashboard).not.toHaveBeenCalled();
    expect(real.getShellSummary).not.toHaveBeenCalled();
    expect(recorded).toEqual(["empty", "empty"]);
  });
});
