import { describe, expect, it, vi } from "vitest";
import { checkInRequestSchema, createConsultationClient } from ".";

const ID = "3b0f2c1e-6a53-4f0e-9a55-0d7d3c1f2a10";
const answer = (ok: boolean, body: unknown) => vi.fn(async () => ({ ok, json: async () => body }));

describe("consultation client", () => {
  it("posts JSON with the caller's headers and reads the answer", async () => {
    const fetch = answer(true, { state: "waiting" });
    const api = createConsultationClient({
      baseUrl: "https://site.test",
      fetch,
      headers: () => ({ authorization: "Bearer t" }),
    });
    expect(await api.join(ID)).toEqual({ ok: true, data: { state: "waiting" } });
    expect(fetch).toHaveBeenCalledWith(
      `https://site.test/api/v1/consultations/${ID}/join`,
      expect.objectContaining({
        method: "POST",
        body: "{}",
        headers: expect.objectContaining({
          authorization: "Bearer t",
          "content-type": "application/json",
        }),
      }),
    );
  });
  it("returns the server's error key", async () => {
    const api = createConsultationClient({ fetch: answer(false, { error: "too_early" }) });
    expect(await api.join(ID)).toEqual({ ok: false, error: "too_early" });
  });
  it.each([
    ["an unknown error", answer(false, { error: "SQL broke" })],
    ["a wrong shape", answer(true, { state: "ready" })],
    ["no network", vi.fn(async () => Promise.reject(new Error("offline")))],
  ])("treats %s as unavailable", async (_name, fetch) => {
    const api = createConsultationClient({ fetch });
    expect(await api.join(ID)).toEqual({ ok: false, error: "unavailable" });
  });
  it("accepts a provider connection id and refuses anything odd", () => {
    const ok = { camera: true, microphone: false };
    expect(checkInRequestSchema.safeParse({ ...ok, connection: "PA_abc-1" }).success).toBe(true);
    expect(checkInRequestSchema.safeParse({ ...ok, connection: "a b" }).success).toBe(false);
    expect(checkInRequestSchema.safeParse({ ...ok, connection: "x".repeat(65) }).success).toBe(
      false,
    );
  });
});
