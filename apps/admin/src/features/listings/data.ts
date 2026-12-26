import { cache } from "react";
import { createClient } from "@acurexpress/db/server";
import {
  LISTING_VIEWS,
  parseListingDetail,
  parseListingPage,
  type ListingDetail,
  type ListingView,
} from "./schema";
import { toListingError } from "./errors";

/** Read wrappers for the Listings pages (L1 §5.1). The database checks the session and permissions. */
export const LISTING_PAGE_SIZE = 25;
export const LISTING_READ_PERMISSIONS = [
  "partner.shop.read",
  "partner.clinic.read",
  "partner.doctor.read",
] as const;

export function parseListingView(value: unknown): ListingView {
  return typeof value === "string" && (LISTING_VIEWS as readonly string[]).includes(value)
    ? (value as ListingView)
    : "pins";
}

export function parseListingSearch(value: unknown): { q: string | null; tooShort: boolean } {
  const raw = typeof value === "string" ? value.trim() : "";
  if (raw.length === 0) return { q: null, tooShort: false };
  if (raw.length < 2) return { q: null, tooShort: true };
  return { q: raw.slice(0, 60), tooShort: false };
}

export async function listingList(
  view: ListingView,
  q: string | null,
  after?: { at: string; id: string },
) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_listings", {
    p_view: view,
    p_limit: LISTING_PAGE_SIZE,
    ...(q ? { p_search: q } : {}),
    ...(after ? { p_after: after } : {}),
  });
  if (error) return { error: toListingError(error) } as const;
  const page = parseListingPage(data);
  if (!page) throw new Error("listings_unparsable");
  return page;
}

/** The listing, "not_found" (also for no permission), or throws. */
export async function listingDetail(reference: string): Promise<ListingDetail | "not_found"> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_listing_get", { p_reference: reference });
  if (error) {
    if (toListingError(error) === "not_found") return "not_found";
    throw new Error("listing_unavailable");
  }
  const parsed = parseListingDetail(data);
  if (!parsed) throw new Error("listing_unparsable");
  return parsed;
}

export async function listingCounts(): Promise<{ pins: number; hidden: number; requests: number }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_listing_counts");
  if (error || !data) return { pins: 0, hidden: 0, requests: 0 };
  const count = (name: string) =>
    Number(data.find((row) => row.view_name === name)?.item_count ?? 0);
  return { pins: count("pins"), hidden: count("hidden"), requests: count("location_requests") };
}

/** L1.3 §16.7: patient-directory status of one application (null when unavailable or not permitted). */
export type ListingStatus = {
  exists: boolean;
  reference?: string;
  type?: string;
  listed?: boolean;
  reasons?: string[];
  on_map?: boolean;
  pin_state?: string;
  shop_state?: string | null;
};
// Cached per request: the application page's header (logo) and its directory card both ask.
export const listingStatus = cache(async (applicationId: string): Promise<ListingStatus | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_listing_status", {
    p_application: applicationId,
  });
  if (error || !data || typeof data !== "object") return null;
  return data as ListingStatus;
});

/** L2 §8: pending location change requests the caller may read. */
export type LocationRequestRow = {
  id: string;
  application_id: string;
  reference: string;
  type: string;
  name: string | null;
  created_at: string;
};
export async function locationRequests(): Promise<LocationRequestRow[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_location_requests", { p_limit: 100 });
  if (error || !data || typeof data !== "object") return null;
  return ((data as { rows?: LocationRequestRow[] }).rows ?? []) as LocationRequestRow[];
}

export type LocationRequestDetail = {
  id: string;
  application_id: string;
  reference: string;
  type: string;
  name: string | null;
  address: string | null;
  address_current: boolean;
  old_pin: { lat: number; lng: number; state: string } | null;
  new_pin: { lat: number; lng: number };
  reason: string;
  status: string;
  decision_reason: string | null;
  created_at: string;
  decided_at: string | null;
  decided_by: { kind: string; name: string | null } | null;
  can_decide: boolean;
  is_self: boolean;
};
export async function locationRequest(id: string): Promise<LocationRequestDetail | "not_found"> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_location_request_get", { p_id: id });
  if (error) {
    if (toListingError(error) === "not_found") return "not_found";
    throw new Error("location_request_unavailable");
  }
  return data as unknown as LocationRequestDetail;
}
