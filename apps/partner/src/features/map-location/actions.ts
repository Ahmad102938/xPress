"use server";

import { geocodeIndia } from "@acurexpress/core";
import { limiterKey, within } from "@acurexpress/db/auth";
import { createClient } from "@acurexpress/db/server";
import { requireActionState } from "@/features/gate/gate";
import { partnerLog } from "@/lib/log";

/**
 * L2 partner map pin actions (docs/specs/listing-l2-partner-pins.md §3.1, §8). The database decides
 * every rule (owner, editable state, India box, one pending request, stale address); these validate the
 * input shape, call one statement and log the outcome only. Coordinates and addresses are never logged.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type PinError =
  | "invalid_input"
  | "not_editable"
  | "not_allowed"
  | "rate_limited"
  | "stale_request"
  | "already_pending"
  | "not_found"
  | "invalid_transition"
  | "geocode_failed"
  | "maps_not_configured"
  | "unavailable";
type Fail = { ok: false; error: PinError };
const KNOWN: readonly string[] = [
  "invalid_input",
  "not_editable",
  "rate_limited",
  "stale_request",
  "already_pending",
  "not_found",
  "invalid_transition",
];

function fail(error: PinError): Fail {
  partnerLog("partner.location", { outcome: error });
  return { ok: false, error };
}
function dbError(error: { message?: string } | null): Fail {
  const key = error?.message ?? "";
  return fail(KNOWN.includes(key) ? (key as PinError) : "unavailable");
}
const inIndia = (lat: number, lng: number) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= 6 &&
  lat <= 37.6 &&
  lng >= 68 &&
  lng <= 97.5;

/** Registration: save the pin on the caller's own editable application. */
export async function saveApplicationLocation(input: {
  applicationId: string;
  lat: number;
  lng: number;
}): Promise<{ ok: true } | Fail> {
  const applicationId = String(input.applicationId ?? "");
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (!UUID.test(applicationId) || !inIndia(lat, lng)) return fail("invalid_input");
  const allowed = await requireActionState(["onboarding_edit"]);
  if (!allowed.ok) return fail(allowed.error);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("partner_applications")
    .update({ location_lat: lat, location_lng: lng })
    .eq("id", applicationId)
    .select("id");
  if (error) return fail(error.code === "22023" ? "invalid_input" : "unavailable");
  if (!data || data.length === 0) return fail("not_editable");
  partnerLog("partner.location", { outcome: "ok" });
  return { ok: true };
}

/**
 * "Place pin from my address": geocodes the caller's own application address (never another one), at most
 * partnerGeocodePerUser times an hour. Returns the point; the client shows it and the partner saves.
 */
export async function locateFromAddress(input: {
  applicationId: string;
}): Promise<{ ok: true; lat: number; lng: number } | Fail> {
  const applicationId = String(input.applicationId ?? "");
  if (!UUID.test(applicationId)) return fail("invalid_input");
  const allowed = await requireActionState(["onboarding_edit", "dashboard"]);
  if (!allowed.ok) return fail(allowed.error);
  const key = process.env.GOOGLE_MAPS_SERVER_KEY?.trim();
  if (!key) return fail("maps_not_configured");
  const supabase = await createClient();
  const { data: app } = await supabase
    .from("partner_applications")
    .select("address_line1,address_line2,landmark,city,pincode")
    .eq("id", applicationId)
    .maybeSingle();
  if (!app || !app.address_line1 || !app.city) return fail("not_found");
  const limit = await within([
    {
      limit: "partnerGeocodePerUser",
      key: limiterKey("partnerGeocodePerUser", allowed.gate.user.id),
    },
  ]);
  if (limit !== true) return fail(limit === false ? "rate_limited" : "unavailable");
  const address = [
    app.address_line1,
    app.address_line2,
    app.landmark,
    app.city,
    app.pincode,
    "India",
  ]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(", ");
  try {
    const point = await geocodeIndia({ address }, key);
    if (point === "no_result") return fail("geocode_failed");
    partnerLog("partner.location", { outcome: "ok" });
    return { ok: true, ...point };
  } catch {
    return fail("geocode_failed");
  }
}

/** Approved shop or clinic: ask HCQ to move the public pin. */
export async function requestLocationChange(input: {
  applicationId: string;
  lat: number;
  lng: number;
  reason: string;
  addressKey: string;
}): Promise<{ ok: true } | Fail> {
  const applicationId = String(input.applicationId ?? "");
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  const reason = String(input.reason ?? "").trim();
  const addressKey = String(input.addressKey ?? "");
  if (!UUID.test(applicationId) || !inIndia(lat, lng) || reason.length < 1 || reason.length > 500)
    return fail("invalid_input");
  const allowed = await requireActionState(["dashboard", "onboarding_status"]);
  if (!allowed.ok) return fail(allowed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_location_change", {
    p_application: applicationId,
    p_lat: lat,
    p_lng: lng,
    p_reason: reason,
    p_address_key: addressKey,
  });
  if (error) return dbError(error);
  partnerLog("partner.location", { outcome: "ok" });
  return { ok: true };
}

export async function withdrawLocationRequest(input: {
  requestId: string;
}): Promise<{ ok: true } | Fail> {
  const requestId = String(input.requestId ?? "");
  if (!UUID.test(requestId)) return fail("invalid_input");
  const allowed = await requireActionState(["dashboard", "onboarding_status"]);
  if (!allowed.ok) return fail(allowed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_location_request", { p_id: requestId });
  if (error) return dbError(error);
  partnerLog("partner.location", { outcome: "ok" });
  return { ok: true };
}
