// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { VideoEvent, VideoProvider } from "..";
import { closeLeftoverRooms, handleVideoWebhook } from "./webhook";

const EVENT: VideoEvent = {
  id: "EV_1",
  type: "joined",
  room: "r_abc",
  identity: "p_1",
  connection: "PA_1",
  at: "2027-01-05T04:31:00.000Z",
};
function setup(verified: VideoEvent | "ignored" | null, outcome = "stored", closeRoom = false) {
  const provider = {
    createRoom: vi.fn(),
    createJoinToken: vi.fn(),
    listParticipants: vi.fn(),
    endRoom: vi.fn(async () => undefined),
    verifyWebhook: vi.fn(async () => verified),
  } as unknown as VideoProvider & {
    endRoom: ReturnType<typeof vi.fn>;
    verifyWebhook: ReturnType<typeof vi.fn>;
  };
  return { provider, record: vi.fn(async () => ({ outcome, closeRoom })), log: vi.fn() };
}
const hook = (body = '{"a": 1}', type = "application/webhook+json") =>
  new Request("https://site.test/api/webhooks/livekit", {
    method: "POST",
    headers: { "content-type": type, authorization: "jwt" },
    body,
  });

describe("the webhook", () => {
  it("checks the signature over the exact body, then stores the event", async () => {
    const s = setup(EVENT);
    expect((await handleVideoWebhook(hook('{"a":  1}\n'), s)).status).toBe(200);
    expect(s.provider.verifyWebhook).toHaveBeenCalledWith('{"a":  1}\n', "jwt");
    expect(s.record).toHaveBeenCalledWith(EVENT);
  });
  it("stores nothing without a valid signature", async () => {
    const s = setup(null);
    expect((await handleVideoWebhook(hook(), s)).status).toBe(401);
    expect(s.record).not.toHaveBeenCalled();
  });
  it("accepts only LiveKit's content type, and a reasonable size", async () => {
    const s = setup(EVENT);
    expect((await handleVideoWebhook(hook("{}", "application/json"), s)).status).toBe(415);
    expect((await handleVideoWebhook(hook("x".repeat(70_000)), s)).status).toBe(413);
    expect(s.provider.verifyWebhook).not.toHaveBeenCalled();
    expect(
      (await handleVideoWebhook(hook("{}", "application/webhook+json; charset=utf-8"), s)).status,
    ).toBe(200);
  });
  it.each(["duplicate", "unknown", "ignored"])(
    "answers 200 to a %s event, so it is not sent again",
    async (outcome) => {
      expect((await handleVideoWebhook(hook(), setup(EVENT, outcome))).status).toBe(200);
    },
  );
  it("asks for it again when the database failed", async () => {
    const s = { ...setup(EVENT), record: vi.fn(async () => Promise.reject(new Error("db"))) };
    expect((await handleVideoWebhook(hook(), s)).status).toBe(500);
  });
  it("ends the room when someone joined a closed call", async () => {
    const s = setup(EVENT, "stored", true);
    await handleVideoWebhook(hook(), s);
    expect(s.provider.endRoom).toHaveBeenCalledWith("r_abc");
  });
  it("is unavailable without configuration", async () => {
    expect((await handleVideoWebhook(hook(), { ...setup(EVENT), provider: null })).status).toBe(
      503,
    );
  });
});

it("the clean-up marks only the rooms it really ended", async () => {
  const s = setup(EVENT);
  s.provider.endRoom.mockRejectedValueOnce(new Error("down"));
  const mark = vi.fn(async () => undefined);
  expect(
    await closeLeftoverRooms({ provider: s.provider, list: async () => ["r_1", "r_2"], mark }),
  ).toEqual({ closed: 1, failed: 1 });
  expect(mark.mock.calls).toEqual([["r_2"]]);
});
