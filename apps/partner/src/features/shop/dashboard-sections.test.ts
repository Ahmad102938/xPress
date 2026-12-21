import { describe, expect, it } from "vitest";
import type { ShopDashboardVM } from "@/portal/data";
import { completenessKpi, shopDashboardSections } from "./dashboard-sections";

const base: ShopDashboardVM = {
  type: "shop",
  listing: "not_visible",
  checklist: [],
  today: { open: false, from: null, to: null, temporarilyClosed: false },
  kpis: [],
  recentRequests: [],
  earnings: null,
  messages: [],
  documents: [],
};

describe("shopDashboardSections (S-UI1 §6.1)", () => {
  it("real shop: request KPIs, requests and earnings are examples", () => {
    const vm = { ...base, notifications: [{ id: "n1" }] as ShopDashboardVM["notifications"] };
    expect(shopDashboardSections(vm, true)).toEqual({
      kpis: "example",
      requests: "example",
      earnings: "example",
      messages: "real",
    });
  });

  it("empty real data renders empty states, never examples", () => {
    expect(shopDashboardSections({ ...base, notifications: [] }, true).messages).toBe("empty");
  });

  it("sample shop: every section is real", () => {
    const vm: ShopDashboardVM = {
      ...base,
      kpis: [{ key: "newRequests", value: 3, format: "count" }],
      recentRequests: [
        { id: "R1", type: "booking_help", status: "new", receivedAt: "", preferred: null },
      ],
      earnings: { thisWeek: 1, nextSettlementOn: null, cycleLabel: "", weekly: [] },
      messages: [{ id: "m", kind: "notice", title: "", body: "", date: "", unread: false }],
    };
    expect(shopDashboardSections(vm, false)).toEqual({
      kpis: "real",
      requests: "real",
      earnings: "real",
      messages: "real",
    });
  });

  it("sample shop without earnings hides the earnings card", () => {
    expect(shopDashboardSections(base, false).earnings).toBe("hidden");
  });
});

describe("completenessKpi", () => {
  it("counts required items only", () => {
    const k = completenessKpi([
      { key: "a", state: "done", href: "" },
      { key: "b", state: "needs_setup", href: "" },
      { key: "photo", state: "needs_setup", href: "", required: false },
    ]);
    expect(k).toMatchObject({ key: "completeness", value: 50, format: "percent", progress: 50 });
  });

  it("an empty checklist is 100%", () => {
    expect(completenessKpi([]).value).toBe(100);
  });
});
