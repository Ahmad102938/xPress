// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { VideoProvider } from "..";
import { handleConsultation, parseConsultationList, type ConsultationDeps } from "./consultations";

const ID = "3b0f2c1e-6a53-4f0e-9a55-0d7d3c1f2a10";
const dbState = (extra: object = {}) => ({
  id: ID,
  reference: "APT-AAAA2222",
  starts_at: "2027-01-05T04:30:00+00:00",
  ends_at: "2027-01-05T05:00:00+00:00",
  opens_at: "2027-01-05T04:20:00+00:00",
  closes_at: "2027-01-05T05:15:00+00:00",
  server_now: "2027-01-05T04:31:00+00:00",
  status: "live",
  result: null,
  blocked: null,
  patient_waiting: false,
  admitted: true,
  can_end: true,
  doctor: { reference: "DOC-1", name: "Dr Test", speciality: null },
  patient_name: "Test Patient",
  ...extra,
});
type Answer = { data: unknown; error: { message?: string } | null };
function setup(
  answers: Record<string, Answer>,
  over: Partial<ConsultationDeps> = {},
  cookie = true,
) {
  const provider = {
    createRoom: vi.fn(async () => undefined),
    createJoinToken: vi.fn(async () => ({
      url: "wss://x",
      token: "jwt",
      expiresAt: "2027-01-05T04:41:00Z",
    })),
    endRoom: vi.fn(async () => undefined),
    listParticipants: vi.fn(async () => []),
    verifyWebhook: vi.fn(async () => null),
  } satisfies VideoProvider;
  const rpc = vi.fn(
    async (fn: string) => answers[fn] ?? { data: null, error: { message: "boom" } },
  );
  const log = vi.fn();
  const deps: ConsultationDeps = {
    side: "patient",
    enabled: true,
    auth: async () => ({ userId: "u1", rpc, cookie }),
    limit: async () => true,
    provider,
    log,
    ...over,
  };
  return { deps, provider, rpc, log };
}
const post = (action: string, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Request(`https://site.test/api/v1/consultations/${ID}/${action}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://site.test", ...headers },
    body: JSON.stringify(body),
  });
const READY = { data: { state: "ready", room: "r_abc", identity: "p_abc" }, error: null };
const call = async (request: Request, action: string, deps: ConsultationDeps, id = ID) => {
  const res = await handleConsultation(request, { id, action }, deps);
  return { status: res.status, body: await res.json().catch(() => null), res };
};

describe("joining", () => {
  it("makes the room first, then the pass for this person only", async () => {
    const s = setup({
      consultation_join: READY,
      consultation_state: { data: dbState(), error: null },
    });
    const r = await call(post("join"), "join", s.deps);
    expect(r.body).toEqual({
      state: "ready",
      url: "wss://x",
      token: "jwt",
      expiresAt: "2027-01-05T04:41:00Z",
    });
    expect(s.rpc).toHaveBeenCalledWith("consultation_join", { p_id: ID, p_side: "patient" });
    expect(s.provider.createJoinToken).toHaveBeenCalledWith({ room: "r_abc", identity: "p_abc" });
    expect(s.provider.createRoom.mock.invocationCallOrder[0]!).toBeLessThan(
      s.provider.createJoinToken.mock.invocationCallOrder[0]!,
    );
    expect(r.res.headers.get("cache-control")).toContain("no-store");
  });
  it("gives a waiting patient no pass and makes no room", async () => {
    const s = setup({ consultation_join: { data: { state: "waiting" }, error: null } });
    expect((await call(post("join"), "join", s.deps)).body).toEqual({ state: "waiting" });
    expect(s.provider.createRoom).not.toHaveBeenCalled();
    expect(s.provider.createJoinToken).not.toHaveBeenCalled();
  });
  it.each([
    ["not_found", 404],
    ["too_early", 409],
    ["too_late", 409],
    ["not_confirmed", 409],
    ["doctor_unavailable", 409],
  ])("passes on the database's %s", async (key, status) => {
    const s = setup({ consultation_join: { data: null, error: { message: key } } });
    expect(await call(post("join"), "join", s.deps)).toMatchObject({
      status,
      body: { error: key },
    });
    expect(s.provider.createJoinToken).not.toHaveBeenCalled();
  });
  it("closes the room again when the call ended meanwhile", async () => {
    const s = setup({
      consultation_join: READY,
      consultation_state: { data: dbState({ status: "ended", blocked: "ended" }), error: null },
    });
    expect((await call(post("join"), "join", s.deps)).body).toEqual({ error: "ended" });
    expect(s.provider.endRoom).toHaveBeenCalledWith("r_abc");
    expect(s.provider.createJoinToken).not.toHaveBeenCalled();
  });
  it("is unavailable, without raw text, when LiveKit or the database fails", async () => {
    const s = setup({ consultation_join: READY });
    s.provider.createRoom.mockRejectedValueOnce(new Error("secret detail"));
    expect(await call(post("join"), "join", s.deps)).toMatchObject({
      status: 503,
      body: { error: "unavailable" },
    });
    const db = setup({ consultation_join: { data: null, error: { message: 'relation "x"' } } });
    expect((await call(post("join"), "join", db.deps)).body).toEqual({ error: "unavailable" });
    expect((await call(post("join"), "join", setup({}, { provider: null }).deps)).status).toBe(503);
  });
});

describe("requests that never reach the database", () => {
  it("refuses a side's forbidden action, an unknown one and a flag that is off", async () => {
    for (const action of ["admit", "end", "delete"]) {
      const s = setup({});
      expect((await call(post(action), action, s.deps)).status).toBe(404);
      expect(s.rpc).not.toHaveBeenCalled();
    }
    const off = setup({ consultation_join: READY }, { enabled: false });
    expect((await call(post("join"), "join", off.deps)).status).toBe(404);
    expect(off.rpc).not.toHaveBeenCalled();
  });
  it("refuses signed-out callers, bad ids, other methods and other content types", async () => {
    expect(
      (await call(post("join"), "join", setup({}, { auth: async () => null }).deps)).status,
    ).toBe(401);
    expect((await call(post("join"), "join", setup({}).deps, "abc")).status).toBe(404);
    expect((await call(new Request("https://site.test/x"), "join", setup({}).deps)).status).toBe(
      405,
    );
    expect(
      (await call(post("join", {}, { "content-type": "text/plain" }), "join", setup({}).deps))
        .status,
    ).toBe(400);
  });
  it("refuses a cookie sent from another site, but not a Bearer token", async () => {
    const answers = { consultation_join: { data: { state: "waiting" }, error: null } };
    const foreign = { origin: "https://evil.test" };
    expect((await call(post("join", {}, foreign), "join", setup(answers).deps)).status).toBe(400);
    expect(
      (
        await call(
          post("join", {}, { "sec-fetch-site": "cross-site" }),
          "join",
          setup(answers).deps,
        )
      ).status,
    ).toBe(400);
    expect(
      (await call(post("join", {}, foreign), "join", setup(answers, {}, false).deps)).status,
    ).toBe(200);
  });
  it("counts requests and fails closed", async () => {
    expect(
      (await call(post("join"), "join", setup({}, { limit: async () => false }).deps)).status,
    ).toBe(429);
    expect(
      (await call(post("join"), "join", setup({}, { limit: async () => "error" }).deps)).status,
    ).toBe(503);
  });
});

describe("check-in, admit, end and state", () => {
  const body = { connection: "PA_1", camera: true, microphone: false };
  it("records a check-in, even with the flag off", async () => {
    const s = setup(
      { consultation_check_in: { data: { ended: false }, error: null } },
      { enabled: false },
    );
    expect((await call(post("check-in", body), "check-in", s.deps)).body).toEqual({ ended: false });
    expect(s.rpc).toHaveBeenCalledWith("consultation_check_in", {
      p_id: ID,
      p_side: "patient",
      p_connection: "PA_1",
      p_camera: true,
      p_mic: false,
    });
  });
  it("ends the room when a check-in finds the call over, without naming the room to the browser", async () => {
    const s = setup({
      consultation_check_in: { data: { ended: true, room: "r_abc" }, error: null },
    });
    expect((await call(post("check-in", body), "check-in", s.deps)).body).toEqual({ ended: true });
    expect(s.provider.endRoom).toHaveBeenCalledWith("r_abc");
  });
  it("refuses a malformed check-in", async () => {
    expect(
      (await call(post("check-in", { connection: 1 }), "check-in", setup({}).deps)).status,
    ).toBe(400);
  });
  it("lets the doctor admit and end; a provider failure does not undo the end", async () => {
    const s = setup(
      {
        consultation_admit: { data: null, error: null },
        consultation_end: { data: { room: "r_abc" }, error: null },
      },
      { side: "doctor" },
    );
    expect((await call(post("admit"), "admit", s.deps)).body).toEqual({ ok: true });
    s.provider.endRoom.mockRejectedValueOnce(new Error("down"));
    expect((await call(post("end"), "end", s.deps)).body).toEqual({ ok: true });
    expect(s.provider.endRoom).toHaveBeenCalledWith("r_abc");
  });
  it("answers the state and logs no polling; a broken row is unavailable", async () => {
    const get = () => new Request(`https://site.test/api/v1/consultations/${ID}/state`);
    const s = setup({ consultation_state: { data: dbState(), error: null } });
    expect((await call(get(), "state", s.deps)).body).toMatchObject({
      status: "live",
      patientName: "Test Patient",
      canEnd: true,
    });
    expect(s.log).not.toHaveBeenCalled();
    const bad = setup({ consultation_state: { data: { id: ID }, error: null } });
    expect((await call(get(), "state", bad.deps)).status).toBe(503);
  });
  it("drops list rows it cannot trust", () => {
    expect(parseConsultationList([dbState(), { id: "x" }, null])).toHaveLength(1);
    expect(parseConsultationList("no")).toEqual([]);
  });
});

describe("chat", () => {
  const CID = "00000000-0000-4000-8000-000000000001";
  const stored = { seq: 3, from: "patient", body: "secret words", sent_at: "2027-01-05T04:40:00Z" };
  const get = (q = "?after=2") =>
    new Request(`https://site.test/api/v1/consultations/${ID}/messages${q}`);

  it("lists what is new, in the contract's shape", async () => {
    const s = setup({ consultation_messages_list: { data: [stored], error: null } });
    const r = await call(get(), "messages", s.deps);
    expect(r.body).toEqual({
      messages: [{ seq: 3, from: "patient", body: "secret words", sentAt: stored.sent_at }],
    });
    expect(s.rpc).toHaveBeenCalledWith("consultation_messages_list", {
      p_id: ID,
      p_side: "patient",
      p_after: 2,
    });
    expect(s.log).not.toHaveBeenCalled();
  });
  it("fails the whole answer on a row it cannot read, so no message is skipped for good", async () => {
    const s = setup({
      consultation_messages_list: { data: [stored, { ...stored, seq: "x" }], error: null },
    });
    expect((await call(get(), "messages", s.deps)).status).toBe(503);
  });
  it.each(["?after=-1", "?after=abc", "?after=1.5"])("refuses %s", async (q) => {
    const s = setup({});
    expect((await call(get(q), "messages", s.deps)).status).toBe(400);
    expect(s.rpc).not.toHaveBeenCalled();
  });
  it("sends for the signed-in side only, and never logs the text", async () => {
    const s = setup({ consultation_message_send: { data: stored, error: null } });
    const body = { clientId: CID, body: " secret words ", side: "doctor" };
    const r = await call(post("send", body), "send", s.deps);
    expect(r.body.message.body).toBe("secret words");
    expect(s.rpc).toHaveBeenCalledWith("consultation_message_send", {
      p_id: ID,
      p_side: "patient",
      p_client_id: CID,
      p_body: "secret words",
    });
    expect(JSON.stringify(s.log.mock.calls)).not.toContain("secret");
  });
  it("removes what Postgres cannot store before asking it; whole emoji stay", async () => {
    const s = setup({ consultation_message_send: { data: stored, error: null } });
    await call(
      post("send", { clientId: CID, body: "a\u0000b\ud83d c \ud83d\ude00" }),
      "send",
      s.deps,
    );
    expect(s.rpc.mock.calls[0]).toEqual([
      "consultation_message_send",
      expect.objectContaining({ p_body: "ab c \ud83d\ude00" }),
    ]);
  });
  it.each([
    { clientId: CID, body: "  " },
    { clientId: CID, body: "x".repeat(1001) },
    { body: "x" },
  ])("refuses an unusable message", async (body) => {
    const s = setup({});
    expect((await call(post("send", body), "send", s.deps)).status).toBe(400);
    expect(s.rpc).not.toHaveBeenCalled();
  });
  it("refuses another site's page", async () => {
    const s = setup({});
    const r = await call(
      post("send", { clientId: CID, body: "x" }, { origin: "https://evil.test" }),
      "send",
      s.deps,
    );
    expect(r.status).toBe(400);
  });
});
