import type { ChecklistItem, Kpi, ShopDashboardVM } from "@/portal/data";

/**
 * S-UI1 (docs/specs/shop-ui-redesign.md §5, §6.1): which state each dashboard section is in. A real
 * shop has no requests or earnings source yet, so those sections are examples; messages are its own
 * notifications or an empty state. A sample shop shows its sample data everywhere.
 */
export interface ShopDashboardSections {
  kpis: "real" | "example";
  requests: "real" | "example";
  earnings: "real" | "example" | "hidden";
  messages: "real" | "empty";
}

export function shopDashboardSections(vm: ShopDashboardVM, real: boolean): ShopDashboardSections {
  if (real)
    return {
      kpis: "example",
      requests: "example",
      earnings: "example",
      messages: (vm.notifications ?? []).length > 0 ? "real" : "empty",
    };
  return {
    kpis: "real",
    requests: "real",
    earnings: vm.earnings ? "real" : "hidden",
    messages: vm.messages.length > 0 ? "real" : "empty",
  };
}

/** Profile completeness from the required checklist items (the same number the checklist shows). */
export function completenessKpi(checklist: ChecklistItem[]): Kpi {
  const required = checklist.filter((c) => c.required !== false);
  const done = required.filter((c) => c.state === "done").length;
  const percent = required.length ? Math.round((done / required.length) * 100) : 100;
  return { key: "completeness", value: percent, format: "percent", progress: percent };
}
