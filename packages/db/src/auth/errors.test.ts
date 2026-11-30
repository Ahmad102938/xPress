import { describe, expect, it } from "vitest";
import { AUTH_ERROR } from "@acurexpress/core";
import { isProviderLimited, toPublicAuthError } from "./errors";
import { limiterSecretFingerprint } from "./fingerprint";

const CODES = [
  "user_not_found",
  "email_exists",
  "phone_exists",
  "user_already_exists",
  "otp_expired",
  "otp_disabled",
  "over_email_send_rate_limit",
  "over_sms_send_rate_limit",
  "over_request_rate_limit",
  "invalid_credentials",
  "captcha_failed",
  "signup_disabled",
  "identity_already_exists",
  "unexpected_failure",
  "something_new",
];

describe("toPublicAuthError (T2-12)", () => {
  it("maps every known and unknown code to a public key that never names an account", () => {
    for (const context of ["send", "verify", "oauth", "profile"] as const) {
      for (const code of CODES) {
        const key = toPublicAuthError({ code }, context);
        expect(AUTH_ERROR).toContain(key);
        if (context !== "profile") expect(key).not.toMatch(/exist|not_found|registered|in_use/);
      }
    }
  });
});

describe("isProviderLimited", () => {
  it("detects Supabase's own send limits", () => {
    expect(isProviderLimited({ code: "over_email_send_rate_limit" })).toBe(true);
    expect(isProviderLimited({ status: 429 })).toBe(true);
    expect(isProviderLimited({ code: "otp_expired", status: 400 })).toBe(false);
    expect(isProviderLimited(null)).toBe(false);
  });
});

describe("limiterSecretFingerprint (T2-14)", () => {
  it("is 8 hex characters and never the secret", () => {
    const fp = limiterSecretFingerprint({ RATE_LIMIT_HMAC_SECRET: "a-long-shared-secret" });
    expect(fp).toMatch(/^[0-9a-f]{8}$/);
    expect("a-long-shared-secret").not.toContain(fp);
    expect(limiterSecretFingerprint({ RATE_LIMIT_HMAC_SECRET: "other" })).not.toBe(fp);
  });
});
