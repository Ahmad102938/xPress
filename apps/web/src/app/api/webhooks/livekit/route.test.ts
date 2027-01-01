// @vitest-environment node
import { createHmac, createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const record = vi.fn(async () => ({ outcome: "stored", closeRoom: false }));
vi.mock("@acurexpress/db/admin", () => ({ recordConsultationEvent: record }));
vi.stubEnv("LIVEKIT_URL", "wss://video.example.test");
vi.stubEnv("LIVEKIT_API_KEY", "test-key");
vi.stubEnv("LIVEKIT_API_SECRET", "test-secret-of-a-sensible-length-1234");
vi.stubEnv("VIDEO_PROVIDER", "fake");
const { POST } = await import("./route");
const { config } = await import("@/proxy");

/** The signature LiveKit sends: a token holding the body's SHA-256, made here without the SDK. */
function sign(body: string, secret = "test-secret-of-a-sensible-length-1234", age = 0) {
  const now = Math.floor(Date.now() / 1000) - age;
  const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const head = `${part({ alg: "HS256", typ: "JWT" })}.${part({
    iss: "test-key",
    nbf: now,
    exp: now + 300,
    sha256: createHash("sha256").update(body).digest("base64"),
  })}`;
  return `${head}.${createHmac("sha256", secret).update(head).digest("base64url")}`;
}
const body = JSON.stringify({
  event: "participant_joined",
  id: "EV_1",
  createdAt: "1798790000",
  room: { name: "r_1" },
  participant: { identity: "p_1", sid: "PA_1" },
});
const send = (auth: string | null, sent = body) =>
  POST(
    new Request("https://site.test/api/webhooks/livekit", {
      method: "POST",
      headers: {
        "content-type": "application/webhook+json",
        ...(auth ? { authorization: auth } : {}),
      },
      body: sent,
    }),
  );

beforeEach(() => record.mockClear());

describe("POST /api/webhooks/livekit", () => {
  it("stores an event with a genuine signature", async () => {
    expect((await send(sign(body))).status).toBe(200);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ id: "EV_1", type: "joined", room: "r_1", connection: "PA_1" }),
    );
  });
  it.each([
    ["no signature", () => send(null)],
    ["another secret", () => send(sign(body, "a-different-secret-of-enough-length"))],
    ["a changed body", () => send(sign(body), body.replace("p_1", "p_2"))],
    ["an expired signature", () => send(sign(body, undefined, 3600))],
  ])("refuses %s and stores nothing", async (_name, request) => {
    expect((await request()).status).toBe(401);
    expect(record).not.toHaveBeenCalled();
  });
  it("is outside the sign-in proxy", () => {
    expect(new RegExp(`^${config.matcher}$`).test("/api/webhooks/livekit")).toBe(false);
    expect(new RegExp(`^${config.matcher}$`).test("/appointments")).toBe(true);
  });
});
