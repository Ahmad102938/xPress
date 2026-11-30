import { AUTH_ERROR } from "./auth-errors";
import { AUTH_METHOD_IDS } from "./auth-methods";
import { PATIENT_PROFILE_ERROR } from "./patient-profile";

/**
 * Allow-list logger shared by every site (docs/specs/partner-t2-shared-auth.md §6.3; first in
 * docs/specs/auth.md G11 "Observability"). Only the fields below are ever written, and each value
 * must match its allow-list, so a code, phone, email, token, return path or user id can never reach
 * the logs. An app adds its own closed event and outcome lists, never fields.
 */

/** Events every site may log. */
export const BASE_AUTH_EVENTS = [
  "auth.otp_send",
  "auth.otp_verify",
  "auth.oauth_callback",
  "auth.finish_signup",
  "auth.link_identity",
  "auth.contact_change",
  "auth.step_up",
  "auth.sign_out",
  "auth.reverify",
  // Server start: the limiter-secret fingerprint (docs/specs/partner-t2-shared-auth.md T2-14).
  "auth.config",
  "session.idle_sign_out",
  "csp.report",
] as const;

const BASE_OUTCOMES = [
  "ok",
  "invalid_input",
  "failed",
  "cancelled",
  // Supabase Auth refused a send for quota reasons (docs/specs/partner-t2-shared-auth.md §9).
  "provider_limited",
  ...AUTH_ERROR,
  ...PATIENT_PROFILE_ERROR,
];

/** CSP directives a violation report may name. Anything else is dropped. */
const CSP_DIRECTIVES = new Set([
  "default-src",
  "script-src",
  "script-src-elem",
  "script-src-attr",
  "style-src",
  "style-src-elem",
  "style-src-attr",
  "img-src",
  "font-src",
  "connect-src",
  "frame-src",
  "form-action",
  "object-src",
  "base-uri",
  "frame-ancestors",
]);
const BLOCKED_KEYWORDS = new Set(["inline", "eval", "data", "blob", "self"]);

/** Scheme and host only (lower case), or a CSP keyword. Paths, queries and ports are dropped. */
export function normaliseBlockedOrigin(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (BLOCKED_KEYWORDS.has(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    return `${url.protocol}//${url.hostname.toLowerCase()}`;
  } catch {
    return undefined;
  }
}

const METHODS = new Set<string>([...AUTH_METHOD_IDS, "none"]);
const LOCALES = new Set(["en", "hi"]);
const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

export interface AuthLogFields {
  method?: string;
  outcome?: string;
  locale?: string;
  requestId?: string;
  count?: number;
  /** csp.report only. */
  directive?: string;
  /** csp.report only: scheme + host, or a CSP keyword. */
  blockedOrigin?: string;
  /** auth.config only: 8 hex characters of HMAC(secret, "fingerprint"), never the secret. */
  fingerprint?: string;
}

export interface AuthLogger<E extends string> {
  sanitize(event: E, fields: AuthLogFields): Record<string, string | number>;
  log(event: E, fields?: AuthLogFields): void;
}

/** Builds a logger for one app: base events plus `events`, base outcomes plus `outcomes`. */
export function createLogger<E extends string>(config: {
  events: readonly E[];
  outcomes?: readonly string[];
}): AuthLogger<E | (typeof BASE_AUTH_EVENTS)[number]> {
  const outcomes = new Set<string>([...BASE_OUTCOMES, ...(config.outcomes ?? [])]);
  type Event = E | (typeof BASE_AUTH_EVENTS)[number];

  function sanitize(event: Event, fields: AuthLogFields): Record<string, string | number> {
    const entry: Record<string, string | number> = { event };
    if (fields.method && METHODS.has(fields.method)) entry.method = fields.method;
    if (fields.outcome && outcomes.has(fields.outcome)) entry.outcome = fields.outcome;
    if (fields.locale && LOCALES.has(fields.locale)) entry.locale = fields.locale;
    if (fields.requestId && REQUEST_ID.test(fields.requestId)) entry.requestId = fields.requestId;
    if (typeof fields.count === "number" && Number.isInteger(fields.count) && fields.count >= 0)
      entry.count = fields.count;
    if (fields.directive && CSP_DIRECTIVES.has(fields.directive))
      entry.directive = fields.directive;
    const origin = normaliseBlockedOrigin(fields.blockedOrigin);
    if (origin) entry.blockedOrigin = origin;
    if (fields.fingerprint && /^[0-9a-f]{8}$/.test(fields.fingerprint))
      entry.fingerprint = fields.fingerprint;
    return entry;
  }

  return {
    sanitize,
    log(event, fields = {}) {
      // Structured outcome line; every field passed the allow-list above.
      // eslint-disable-next-line no-console
      console.info(JSON.stringify(sanitize(event, fields)));
    },
  };
}
