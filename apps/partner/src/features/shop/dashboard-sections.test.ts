import { describe, expect, it } from "vitest";
import type { ShopDashboardVM } from "@/portal/data";
import { completenessKpi, shopDashboardLayout, shopDashboardSections } from "./dashboard-sections";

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

describe("shopDashboardLayout (dashboard folds)", () => {
  it("an approved shop with every step done: no checklist (the status strip shows), no Submit", () => {
    expect(shopDashboardLayout("approved", 4, 4)).toEqual({
      showChecklist: false,
      checklistComplete: true,
      showSubmit: false,
    });
  });
  it("an approved shop with a step open again (e.g. an expired licence): the checklist comes back, open", () => {
    const layout = shopDashboardLayout("approved", 3, 4);
    expect(layout.showChecklist).toBe(true);
    expect(layout.checklistComplete).toBe(false);
  });
  it("draft and changes requested: Submit shows and the checklist stays", () => {
    for (const state of ["draft", "changes_requested"] as const) {
      const layout = shopDashboardLayout(state, 2, 4);
      expect(layout.showSubmit).toBe(true);
      expect(layout.showChecklist).toBe(true);
    }
    expect(shopDashboardLayout("paused", 4, 4).showChecklist).toBe(true);
  });
  it("in review: the checklist stays (complete, folded by default), no Submit", () => {
    expect(shopDashboardLayout("in_review", 4, 4)).toEqual({
      showChecklist: true,
      checklistComplete: true,
      showSubmit: false,
    });
  });
  it("a sample shop (no profile) keeps the checklist", () => {
    expect(shopDashboardLayout(null, 5, 5).showChecklist).toBe(true);
  });
});
