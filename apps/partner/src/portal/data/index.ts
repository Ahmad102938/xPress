import { isSampleEnv } from "../env";
import { compositeData } from "./composite";
import { emptyData } from "./empty";
import type { PartnerPortalData } from "./types";

export type * from "./types";
export { preloadShopDashboard } from "./supabase-shop";

/**
 * The one entry point for portal data (docs/specs/partner-portal-seed1.md §9; P1 §14.1). Keeps its
 * signature. Real shop workspaces read the database for the six P1 methods; sample workspaces read sample
 * data ONLY when isSampleEnv() (dynamic import inside that branch, so a production render never
 * evaluates it); every other real method reads the empty source (C1: never samples for real workspaces).
 */
export async function getPartnerData(
  env: Record<string, string | undefined> = process.env,
): Promise<PartnerPortalData> {
  const real = await import("./supabase-shop");
  const source = {
    getShellSummary: real.shopShell,
    getDashboard: real.shopDashboard,
    getProfile: real.shopProfile,
    getHours: real.shopHours,
    getDocuments: real.shopDocuments,
    getNotifications: real.shopNotifications,
  };
  const { workspaceNoticeCounts } = await import("@/features/appointments/data");
  if (!isSampleEnv(env)) return compositeData(null, emptyData, source, workspaceNoticeCounts);
  return compositeData(
    (await import("./sample")).sampleData,
    emptyData,
    source,
    workspaceNoticeCounts,
  );
}
