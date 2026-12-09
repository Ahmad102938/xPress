import type { Workspace } from "../types";
import { recordSource, type DataSource } from "./source-marker";
import type { PartnerPortalData, Section } from "./types";

/**
 * The composite portal source (docs/specs/shop-partner-p1.md §14.1). For a real shop workspace the six
 * P1 methods read the database; every other method, and every sample, clinic and doctor workspace, keeps
 * the Seed 1 source for the environment (sample outside production, empty in production). Each answer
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

export function isRealShop(ws: Workspace): boolean {
  return !ws.sample && ws.type === "shop";
}

function available<T>(data: T): Section<T> {
  return { available: true, data };
}

export function compositeData(
  base: PartnerPortalData,
  baseSource: Exclude<DataSource, "real">,
  real: RealShopSource,
): PartnerPortalData {
  const fromBase = <K extends keyof PartnerPortalData>(method: K): PartnerPortalData[K] =>
    ((...args: unknown[]) => {
      recordSource(baseSource);
      return (base[method] as (...a: unknown[]) => unknown)(...args);
    }) as PartnerPortalData[K];

  const composite = Object.fromEntries(
    (Object.keys(base) as (keyof PartnerPortalData)[]).map((m) => [m, fromBase(m)]),
  ) as unknown as PartnerPortalData;

  return {
    ...composite,
    async getShellSummary(ws) {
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
