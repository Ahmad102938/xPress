"use server";

import { createClient } from "@acurexpress/db/server";
import { adminLog } from "@/lib/log";
import { toListingError, type ListingErrorKey } from "./errors";
import { geocodeAddress } from "./geocode";

/**
 * L1 listing actions (docs/specs/listing-l1-public-directory.md §5.1). Every database function checks
 * the staff session, permission, own record and hourly cap itself. Coordinates, addresses and reasons
 * are never logged.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Fail = { ok: false; error: ListingErrorKey };

function fail(error: ListingErrorKey): Fail {
  adminLog("admin.action", { outcome: error });
  return { ok: false, error };
}
function okLog(): void {
  adminLog("admin.action", { outcome: "ok" });
}
const inIndia = (lat: number, lng: number) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= 6 &&
  lat <= 37.6 &&
  lng >= 68 &&
  lng <= 97.5;

/** Suggest a pin from the address: database check + audit first, then Google, then store as suggested. */
export async function suggestPin(input: {
  applicationId: string;
}): Promise<{ ok: true; lat: number; lng: number; addressKey: string } | Fail> {
  const applicationId = String(input.applicationId ?? "");
  if (!UUID.test(applicationId)) return fail("invalid_input");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_listing_pin_request", {
    p_application: applicationId,
  });
  if (error) return fail(toListingError(error));
  const request = data as { address?: unknown; address_key?: unknown } | null;
  const address = typeof request?.address === "string" ? request.address : "";
  const addressKey = typeof request?.address_key === "string" ? request.address_key : "";
  if (!address || !addressKey) return fail("unavailable");
  const geo = await geocodeAddress(address);
  if (!geo.ok) return fail(geo.error);
  const set = await supabase.rpc("admin_set_listing_pin", {
    p_application: applicationId,
    p_lat: geo.lat,
    p_lng: geo.lng,
    p_state: "suggested",
    p_address_key: addressKey,
  });
  if (set.error) return fail(toListingError(set.error));
  okLog();
  return { ok: true, lat: geo.lat, lng: geo.lng, addressKey };
}

/** Confirm the pin where the staff member placed it, for the address they saw. */
export async function confirmPin(input: {
  applicationId: string;
  lat: number;
  lng: number;
  addressKey: string;
}): Promise<{ ok: true } | Fail> {
  const applicationId = String(input.applicationId ?? "");
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  const addressKey = String(input.addressKey ?? "");
  if (!UUID.test(applicationId) || !inIndia(lat, lng) || !/^[0-9a-f]{32}$/.test(addressKey))
    return fail("invalid_input");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_listing_pin", {
    p_application: applicationId,
    p_lat: lat,
    p_lng: lng,
    p_state: "confirmed",
    p_address_key: addressKey,
  });
  if (error) return fail(toListingError(error));
  okLog();
  return { ok: true };
}

export async function setListingHidden(input: {
  applicationId: string;
  hidden: boolean;
  reason?: string;
}): Promise<{ ok: true } | Fail> {
  const applicationId = String(input.applicationId ?? "");
  const reason = String(input.reason ?? "").trim();
  if (!UUID.test(applicationId) || reason.length > 500) return fail("invalid_input");
  const supabase = await createClient();
  const { error } = input.hidden
    ? await supabase.rpc("admin_hide_listing", { p_application: applicationId, p_reason: reason })
    : await supabase.rpc("admin_show_listing", { p_application: applicationId });
  if (error) return fail(toListingError(error));
  okLog();
  return { ok: true };
}

/** L2 §3.2: approve (the public pin moves) or reject (reason shown to the partner) a location request. */
export async function decideLocationRequest(input: {
  requestId: string;
  decision: string;
  reason?: string;
}): Promise<{ ok: true } | Fail> {
  const requestId = String(input.requestId ?? "");
  const decision = String(input.decision ?? "");
  const reason = String(input.reason ?? "").trim();
  if (
    !UUID.test(requestId) ||
    (decision !== "approve" && decision !== "reject") ||
    reason.length > 500
  )
    return fail("invalid_input");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_decide_location_request", {
    p_id: requestId,
    p_decision: decision,
    p_reason: reason,
  });
  if (error) return fail(toListingError(error));
  okLog();
  return { ok: true };
}
