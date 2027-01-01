import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConsultationClient, ConsultationMessage } from "@acurexpress/api-contract";
import { useConsultationChat, type ChatMode } from ".";

const msg = (seq: number, from: "patient" | "doctor", body = `m${seq}`): ConsultationMessage => ({
  seq,
  from,
  body,
  sentAt: "2027-01-05T04:40:00Z",
});
/** A tiny server: what is stored, and the two calls. */
function server(stored: ConsultationMessage[] = []) {
  const messages = vi.fn(async (_id: string, after: number) => ({
    ok: true,
    data: { messages: stored.filter((m) => m.seq > after) },
  }));
  const send = vi.fn(async (_id: string, { body }: { clientId: string; body: string }) => {
    const message = msg(stored.length + 1, "patient", body);
    stored.push(message);
    return { ok: true, data: { message } };
  });
  return { stored, messages, send, client: { messages, send } as unknown as ConsultationClient };
}
let n = 0;
const setup = (client: ConsultationClient, mode: ChatMode = "live") =>
  renderHook(
    (props: { mode: ChatMode }) =>
      useConsultationChat({ client, id: "c", side: "patient", newId: () => `id-${++n}`, ...props }),
    { initialProps: { mode } },
  );
const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  n = 0;
  vi.useFakeTimers();
});
afterEach(() => void vi.useRealTimers());

describe("useConsultationChat", () => {
  it("never skips a message stored just before our own", async () => {
    const s = server([msg(1, "doctor")]);
    const { result } = setup(s.client);
    await tick(0);
    s.stored.push(msg(2, "doctor", "take half"));
    await act(async () => void (await result.current.send("ok")));
    expect(result.current.messages.map((m) => m.seq)).toEqual([1, 3]);
    await tick(6000);
    expect(result.current.messages.map((m) => m.seq)).toEqual([1, 2, 3]);
  });
  it("keeps the id while the words stay the same, and takes a new one when they change", async () => {
    const s = server();
    s.send.mockResolvedValueOnce({ ok: false, error: "unavailable" } as never);
    s.send.mockResolvedValueOnce({ ok: false, error: "unavailable" } as never);
    const { result } = setup(s.client);
    await act(async () => expect(await result.current.send("one tablet")).toBe(false));
    expect(result.current.error).toBe("unavailable");
    await act(async () => void (await result.current.send("one tablet")));
    await act(async () => expect(await result.current.send("half a tablet")).toBe(true));
    expect(s.send.mock.calls.map(([, m]) => m.clientId)).toEqual(["id-1", "id-1", "id-2"]);
    expect(result.current.error).toBeNull();
  });
  it("counts the other person's messages while closed, and none while open", async () => {
    const s = server([msg(1, "doctor"), msg(2, "patient")]);
    const { result } = setup(s.client);
    await tick(0);
    expect(result.current.unread).toBe(1);
    act(() => result.current.setOpen(true));
    expect(result.current.unread).toBe(0);
    act(() => result.current.setOpen(false));
    expect(result.current.unread).toBe(0);
    s.stored.push(msg(3, "doctor"));
    await tick(6000);
    expect(result.current.unread).toBe(1);
  });
  it("asks nothing before the call, and after it only until the first good answer", async () => {
    const s = server([msg(1, "doctor")]);
    const { result, rerender } = setup(s.client, "off");
    await tick(20_000);
    expect(s.messages).not.toHaveBeenCalled();
    s.messages.mockResolvedValueOnce({ ok: false, error: "unavailable" } as never);
    rerender({ mode: "once" });
    await tick(30_000);
    expect(s.messages).toHaveBeenCalledTimes(2);
    expect(result.current.messages).toHaveLength(1);
  });
  it("is not available where the visit has no chat", async () => {
    const s = server();
    s.messages.mockResolvedValue({ ok: false, error: "not_found" } as never);
    const { result } = setup(s.client);
    await tick(0);
    expect(result.current.available).toBe(false);
  });
});
