import { sanitizeNextPath } from "../next-path";
import { PARTNER_TYPES, type PartnerType } from "./config";

/**
 * Return paths the partner site may send a user back to after sign-in
 * (docs/specs/partner-t5-screens.md §4, R30). Anything else becomes "/". `/onboarding/start` may
 * carry `?type=<partner type>` (the landing cards); every other query string is dropped.
 */
const PARTNER_RETURN_PATHS = [
  "/signup/finish",
  "/onboarding",
  "/onboarding/start",
  "/onboarding/documents",
  "/onboarding/review",
  "/onboarding/status",
  "/dashboard",
] as const;

const LOCALES = ["en", "hi"] as const;

export function safePartnerReturnPath(input: unknown): string {
  const safe = sanitizeNextPath(input, LOCALES);
  if (safe === "/") return "/";
  const [pathname = "", query = ""] = safe.split("?", 2);
  const hindi = pathname === "/hi" || pathname.startsWith("/hi/");
  const bare = hindi ? pathname.slice(3) || "/" : pathname;
  const clean = bare.length > 1 ? bare.replace(/\/+$/, "") : bare;
  if (!(PARTNER_RETURN_PATHS as readonly string[]).includes(clean)) return "/";
  const prefix = hindi ? "/hi" : "";
  if (clean === "/onboarding/start") {
    const type = new URLSearchParams(query).get("type");
    if (type && (PARTNER_TYPES as readonly string[]).includes(type)) {
      return `${prefix}${clean}?type=${type}`;
    }
  }
  return `${prefix}${clean}`;
}

/** The partner type preselected on /onboarding/start, or null. */
export function partnerTypeParam(value: string | null | undefined): PartnerType | null {
  return value && (PARTNER_TYPES as readonly string[]).includes(value)
    ? (value as PartnerType)
    : null;
}
