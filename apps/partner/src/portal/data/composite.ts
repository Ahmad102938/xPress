import type { Workspace } from "../types";
import { recordSource } from "./source-marker";
import type { PartnerPortalData, Section } from "./types";

/**
 * The composite portal source (docs/specs/shop-partner-p1.md §14.1). For a real shop workspace the six
 * P1 methods read the database; sample workspaces read sample data (outside production only) and every
 * other method of a real workspace reads the empty source (C1). Each answer
 * records where it came from, so PortalPage can show the sample strip only where sample data is used.
 */
export interface RealShopSource {
  getShellSummary: PartnerPortalData["getShellSummary"];
  getDashboard(ws: Workspace): Promise<import("./types").ShopDashboardVM>;
  getProfile(ws: Workspace): Promise<import("./types").ShopProfileVM>;
  getHours(ws: Workspace): Promise<import("./types").HoursVM>;
  getDocuments(ws: Workspace): Promise<import("./types").DocumentsVM>;
  getNotifications(ws: Workspace): Promise<import("./types").NotificationItem[]>;
}

export const REAL_SHOP_METHODS = [
  "getShellSummary",
  "getDashboard",
  "getProfile",
  "getHours",
  "getDocuments",
  "getNotifications",
] as const;

/** Unread counts from a real clinic's or doctor's booking notices (C7b-2), or null when it has none to read. */
export type WorkspaceNoticeCounts = (
  ws: Workspace,
) => Promise<{ unread: number; appointmentUpdates: number } | null>;

export function isRealShop(ws: Workspace): boolean {
  return !ws.sample && ws.type === "shop";
}

function available<T>(data: T): Section<T> {
  return { available: true, data };
}

/**
 * C1 (docs/specs/clinic-c1-truthful-workspace.md §7): the source is chosen per workspace. A sample
 * workspace reads `sampleBase` (non-null only when isSampleEnv()); a real shop's six P1 methods read the
 * database; every other method of a real workspace reads the empty source. Real workspaces never see
 * sample data, in any environment.
 */
export function compositeData(
  sampleBase: PartnerPortalData | null,
  empty: PartnerPortalData,
  real: RealShopSource,
  noticeCounts?: WorkspaceNoticeCounts,
): PartnerPortalData {
  const fromBase = <K extends keyof PartnerPortalData>(method: K): PartnerPortalData[K] =>
    ((ws: Workspace, ...rest: unknown[]) => {
      const useSample = ws.sample && sampleBase !== null;
      recordSource(useSample ? "sample" : "empty");
      const base = useSample ? sampleBase : empty;
      return (base[method] as (...a: unknown[]) => unknown)(ws, ...rest);
    }) as PartnerPortalData[K];

  const composite = Object.fromEntries(
    (Object.keys(empty) as (keyof PartnerPortalData)[]).map((m) => [m, fromBase(m)]),
  ) as unknown as PartnerPortalData;
  return {
    ...composite,
    async getShellSummary(ws) {
      if (!ws.sample && ws.type !== "shop" && noticeCounts) {
        // A real clinic or doctor: the bell and the Appointments badge count its unread booking notices.
        const base = await composite.getShellSummary(ws);
        const n = await noticeCounts(ws).catch(() => null);
        if (!n) return base;
        return {
          ...base,
          counts: { ...base.counts, appointmentUpdates: n.appointmentUpdates },
          unreadNotifications: n.unread,
        };
      }
      if (!isRealShop(ws)) return composite.getShellSummary(ws);
      recordSource("real");
      return real.getShellSummary(ws);
    },
    async getDashboard(ws) {
      if (!isRealShop(ws)) return composite.getDashboard(ws);
      recordSource("real");
      return available(await real.getDashboard(ws));
    },
    async getProfile(ws) {
      if (!isRealShop(ws)) return composite.getProfile(ws);
      recordSource("real");
      return available(await real.getProfile(ws));
    },
    async getHours(ws) {
      if (!isRealShop(ws)) return composite.getHours(ws);
      recordSource("real");
      return available(await real.getHours(ws));
    },
    async getDocuments(ws) {
      if (!isRealShop(ws)) return composite.getDocuments(ws);
      recordSource("real");
      return available(await real.getDocuments(ws));
    },
    async getNotifications(ws) {
      if (!isRealShop(ws)) return composite.getNotifications(ws);
      recordSource("real");
      return available(await real.getNotifications(ws));
    },
  };
}
