// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const checkStaffLogin = vi.fn();
const sendSignInCode = vi.fn();
const afterCallbacks: Array<() => Promise<void>> = [];

vi.mock("next/server", () => ({ after: (fn: () => Promise<void>) => afterCallbacks.push(fn) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));
vi.mock("@acurexpress/db", () => ({ hasSupabaseEnv: () => true }));
vi.mock("@acurexpress/db/server", () => ({ createClient: vi.fn() }));
vi.mock("@acurexpress/db/auth", () => ({
  checkStaffLogin: (...args: unknown[]) => checkStaffLogin(...args),
  sendSignInCode: (...args: unknown[]) => sendSignInCode(...args),
  endLocalSession: vi.fn(),
  registerStaffSession: vi.fn(),
  sendReverifyCode: vi.fn(),
  verifyReverifyCode: vi.fn(),
  verifySignInCode: vi.fn(),
}));

const { sendStaffCode } = await import("./actions");
const { SEND_MIN_MS } = await import("./timing");

beforeEach(() => {
  vi.stubEnv("AUTH_METHODS", "email");
  vi.useFakeTimers();
  sendSignInCode.mockResolvedValue({ ok: true });
  afterCallbacks.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

async function send(email: string) {
  const pending = sendStaffCode({ email });
  await vi.advanceTimersByTimeAsync(SEND_MIN_MS);
  return pending;
}

describe("sendStaffCode never reveals staff emails (docs/specs/admin-foundation.md TD8)", () => {
  it("returns an identical response for allowed, refused, email-limited and unavailable", async () => {
    const results = [];
    for (const check of ["allowed", "suppressed", "email_limited", "unavailable"]) {
      checkStaffLogin.mockResolvedValueOnce(check);
      results.push(await send("someone@example.test"));
    }
    for (const result of results) expect(result).toEqual({ status: "sent" });
  });

  it("sends only for an allowed email, and only after the response", async () => {
    checkStaffLogin.mockResolvedValueOnce("suppressed");
    await send("not.staff@example.test");
    expect(afterCallbacks).toHaveLength(0);
    checkStaffLogin.mockResolvedValueOnce("allowed");
    await send("staff@example.test");
    expect(sendSignInCode).not.toHaveBeenCalled();
    expect(afterCallbacks).toHaveLength(1);
    await afterCallbacks[0]?.();
    expect(sendSignInCode).toHaveBeenCalledWith(
      expect.objectContaining({
        site: "admin",
        method: "email",
        destination: "staff@example.test",
      }),
    );
  });

  it("a failed send after the response is still the same answer", async () => {
    checkStaffLogin.mockResolvedValueOnce("allowed");
    sendSignInCode.mockResolvedValueOnce({ ok: false, error: "rate_limited" });
    expect(await send("staff@example.test")).toEqual({ status: "sent" });
  });

  it("waits at least the minimum time on every path", async () => {
    checkStaffLogin.mockResolvedValueOnce("suppressed");
    let settled = false;
    const pending = sendStaffCode({ email: "x@example.test" }).then((r) => {
      settled = true;
      return r;
    });
    await vi.advanceTimersByTimeAsync(SEND_MIN_MS - 50);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(50);
    await pending;
    expect(settled).toBe(true);
  });

  it("only an IP limit (independent of the email) shows rate_limited", async () => {
    checkStaffLogin.mockResolvedValueOnce("ip_limited");
    expect(await send("x@example.test")).toEqual({ status: "rate_limited" });
  });

  it("rejects an invalid email before any check", async () => {
    expect(await send("not-an-email")).toEqual({ status: "invalid_email" });
    expect(checkStaffLogin).not.toHaveBeenCalled();
  });

  it("is email-only: with email not enabled nothing is sent", async () => {
    vi.stubEnv("AUTH_METHODS", "google,phone");
    expect(await send("staff@example.test")).toEqual({ status: "unavailable" });
    expect(checkStaffLogin).not.toHaveBeenCalled();
  });
});
