import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "./log";

afterEach(() => vi.restoreAllMocks());

describe("createLogger", () => {
  const logger = createLogger({
    events: ["partner.submit"] as const,
    outcomes: ["already_active"],
  });

  it("keeps only allow-listed fields and values", () => {
    expect(
      logger.sanitize("partner.submit", {
        method: "email",
        outcome: "already_active",
        locale: "hi",
        requestId: "0b9f6c2e-4d3a-4f6b-9c1d-2e3f4a5b6c7d",
        count: 2,
      }),
    ).toEqual({
      event: "partner.submit",
      method: "email",
      outcome: "already_active",
      locale: "hi",
      requestId: "0b9f6c2e-4d3a-4f6b-9c1d-2e3f4a5b6c7d",
      count: 2,
    });
  });

  it("drops unknown values and never lets an app add a field", () => {
    const entry = logger.sanitize("partner.submit", {
      method: "fax",
      outcome: "a.patient@example.test",
      locale: "fr",
      requestId: "x",
      ...({ email: "a.patient@example.test", pan: "ABCDE1234F" } as object),
    });
    expect(entry).toEqual({ event: "partner.submit" });
  });

  it("accepts the shared provider_limited outcome and base events", () => {
    expect(logger.sanitize("auth.otp_send", { outcome: "provider_limited" })).toEqual({
      event: "auth.otp_send",
      outcome: "provider_limited",
    });
  });

  it("writes one JSON line", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    logger.log("auth.sign_out", { outcome: "ok" });
    expect(info).toHaveBeenCalledWith('{"event":"auth.sign_out","outcome":"ok"}');
  });

  it("logs the 8-hex fingerprint on auth.config and drops anything else", () => {
    expect(logger.sanitize("auth.config", { fingerprint: "a1b2c3d4" })).toEqual({
      event: "auth.config",
      fingerprint: "a1b2c3d4",
    });
    expect(logger.sanitize("auth.config", { fingerprint: "local-development-only" })).toEqual({
      event: "auth.config",
    });
  });
});
