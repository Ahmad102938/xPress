import { cache } from "react";
import { createClient } from "@acurexpress/db/server";

/**
 * C1 (docs/specs/clinic-c1-truthful-workspace.md §4, §7): the patient-directory status of the caller's own
 * approved clinic or independent-doctor application, read once per request and shared by the guard and
 * the dashboard card. Never throws: `null` means "no status yet" (no listing row, not found, or an error).
 */
export interface ListingStatus {
  reference: string;
  type: "clinic" | "independent_doctor";
  listed: boolean;
  reasons: string[];
  onMap: boolean;
}

export function parseListingStatus(raw: unknown): ListingStatus | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.reference !== "string" || !/^(CLN|DOC)-[A-Z0-9]+$/.test(r.reference)) return null;
  if (r.type !== "clinic" && r.type !== "independent_doctor") return null;
  const reasons = Array.isArray(r.reasons)
    ? r.reasons.filter((x): x is string => typeof x === "string")
    : [];
  return {
    reference: r.reference,
    type: r.type,
    listed: r.listed === true && reasons.length === 0,
    reasons,
    onMap: r.on_map === true,
  };
}

export const myListingStatus = cache(
  async (applicationId: string): Promise<ListingStatus | null> => {
    try {
      const supabase = await createClient();
      const { data, error } = await supabase.rpc("my_listing_status", {
        p_workspace: applicationId,
      });
      if (error) return null;
      return parseListingStatus(data);
    } catch {
      return null;
    }
  },
);
