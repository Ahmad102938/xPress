// @vitest-environment node
import { createHash } from "node:crypto";
import { AccessToken } from "livekit-server-sdk";
import { describe, expect, it, vi } from "vitest";
import { videoConnectSources } from "../csp";
import { videoConfigFromEnv } from "./config";
import { createLiveKitProvider, type RoomApi } from "./livekit";

const config = {
  url: "wss://call.example.test",
  apiKey: "test-key",
  apiSecret: "test-secret-that-is-long-enough-for-hs256",
  fake: false,
};
const rooms = () =>
  ({
    createRoom: vi.fn(async () => undefined),
    deleteRoom: vi.fn(async () => undefined),
    listParticipants: vi.fn(async () => [{ identity: "d_1", sid: "PA_1" }]),
  }) satisfies RoomApi;
const claims = (jwt: string) =>
  JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString()) as Record<string, unknown>;

async function signed(body: string, secret = config.apiSecret) {
  const token = new AccessToken(config.apiKey, secret);
  token.sha256 = createHash("sha256").update(body).digest("base64");
  return token.toJwt();
}
const event = (extra: object = {}) =>
  JSON.stringify({
    event: "participant_joined",
    id: "EV_1",
    createdAt: "1767260000",
    room: { name: "r_abc", sid: "RM_1" },
    participant: { identity: "p_abc", sid: "PA_9" },
    ...extra,
  });

describe("LiveKit tokens and rooms", () => {
  it("lets one identity into one room for 10 minutes, without admin rights or a name", async () => {
    const pass = await createLiveKitProvider(config, { rooms: rooms() }).createJoinToken({
      room: "r_abc",
      identity: "p_abc",
    });
    const c = claims(pass.token) as { exp: number; nbf: number; sub: string; video: object };
    expect(c.sub).toBe("p_abc");
    expect(c.exp - c.nbf).toBe(600);
    expect(c.video).toEqual({
      roomJoin: true,
      room: "r_abc",
      canPublish: true,
      canPublishSources: ["camera", "microphone"],
      canSubscribe: true,
      canPublishData: false,
      canUpdateOwnMetadata: false,
    });
    expect(c).not.toHaveProperty("name");
    expect(c).not.toHaveProperty("metadata");
    expect(pass.url).toBe("wss://call.example.test");
  });
  it("makes a two-person room that waits for a reconnect, and sends nothing else", async () => {
    const api = rooms();
    await createLiveKitProvider(config, { rooms: api }).createRoom("r_abc");
    expect(api.createRoom).toHaveBeenCalledWith({
      name: "r_abc",
      emptyTimeout: 600,
      departureTimeout: 120,
      maxParticipants: 2,
    });
  });
  it("treats a room that is already gone as ended, and other failures as failures", async () => {
    const api = rooms();
    const provider = createLiveKitProvider(config, { rooms: api });
    api.deleteRoom.mockRejectedValueOnce(Object.assign(new Error("x"), { status: 404 }));
    await expect(provider.endRoom("r_abc")).resolves.toBeUndefined();
    api.deleteRoom.mockRejectedValueOnce(Object.assign(new Error("x"), { status: 500 }));
    await expect(provider.endRoom("r_abc")).rejects.toThrow();
  });
  it("lists who is connected", async () => {
    const provider = createLiveKitProvider(config, { rooms: rooms() });
    expect(await provider.listParticipants("r_abc")).toEqual([
      { identity: "d_1", connection: "PA_1" },
    ]);
  });
});

describe("LiveKit webhooks", () => {
  const provider = createLiveKitProvider(config, { rooms: rooms() });
  it("reads a genuine event", async () => {
    const body = event();
    expect(await provider.verifyWebhook(body, await signed(body))).toEqual({
      id: "EV_1",
      type: "joined",
      room: "r_abc",
      identity: "p_abc",
      connection: "PA_9",
      at: new Date(1767260000 * 1000).toISOString(),
    });
  });
  it("refuses a wrong key, a changed body and a missing signature", async () => {
    const body = event();
    expect(
      await provider.verifyWebhook(body, await signed(body, "another-secret-of-enough-length")),
    ).toBeNull();
    expect(await provider.verifyWebhook(body + " ", await signed(body))).toBeNull();
    expect(await provider.verifyWebhook(body, null)).toBeNull();
    expect(await provider.verifyWebhook(body, "nonsense")).toBeNull();
  });
  it("ignores genuine events we do not use", async () => {
    for (const body of [
      event({ event: "track_published" }),
      event({ id: "" }),
      event({ room: undefined }),
    ])
      expect(await provider.verifyWebhook(body, await signed(body))).toBe("ignored");
  });
});

describe("configuration", () => {
  const env = {
    LIVEKIT_URL: "wss://x.livekit.cloud",
    LIVEKIT_API_KEY: "k",
    LIVEKIT_API_SECRET: "s",
  };
  it("needs all three values", () => {
    expect(videoConfigFromEnv(env)).toMatchObject({ fake: false });
    for (const name of Object.keys(env))
      expect(videoConfigFromEnv({ ...env, [name]: "" })).toBeNull();
  });
  it("never runs the stand-in on a deployed site", () => {
    expect(videoConfigFromEnv({ ...env, VIDEO_PROVIDER: "fake" })).toMatchObject({ fake: true });
    expect(videoConfigFromEnv({ ...env, VIDEO_PROVIDER: "fake", VERCEL: "1" })).toBeNull();
  });
  it("names only the video hosts a page may reach", () => {
    expect(videoConnectSources(env)).toEqual(["wss://*.livekit.cloud", "https://*.livekit.cloud"]);
    expect(videoConnectSources({ LIVEKIT_URL: "ws://localhost:7880" })).toEqual([
      "ws://localhost:7880",
      "http://localhost:7880",
    ]);
    expect(videoConnectSources({})).toEqual([]);
    expect(videoConnectSources({ LIVEKIT_URL: "javascript:alert(1)" })).toEqual([]);
  });
});
