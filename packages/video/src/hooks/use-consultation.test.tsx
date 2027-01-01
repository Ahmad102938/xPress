import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConsultationClient, ConsultationState } from "@acurexpress/api-contract";
import { useConsultation } from ".";

const state = (over: Partial<ConsultationState> = {}): ConsultationState => ({
  id: "3b0f2c1e-6a53-4f0e-9a55-0d7d3c1f2a10",
  reference: "APT-AAAA2222",
  startsAt: "2027-01-05T04:30:00Z",
  endsAt: "2027-01-05T05:00:00Z",
  opensAt: "2027-01-05T04:20:00Z",
  closesAt: "2027-01-05T05:15:00Z",
  serverNow: "2027-01-05T04:31:00Z",
  status: "scheduled",
  result: null,
  blocked: null,
  doctor: { reference: "D", name: "Dr Test", speciality: null },
  patientName: "Test Patient",
  patientWaiting: false,
  admitted: false,
  canEnd: false,
  ...over,
});
const READY = {
  ok: true,
  data: { state: "ready", url: "wss://x", token: "t", expiresAt: "z" },
} as const;
const WAIT = { ok: true, data: { state: "waiting" } } as const;
const client = (over: Partial<Record<keyof ConsultationClient, unknown>> = {}) =>
  ({
    state: vi.fn(async () => ({ ok: true, data: state() })),
    join: vi.fn(async () => WAIT),
    checkIn: vi.fn(async () => ({ ok: true, data: { ended: false } })),
    admit: vi.fn(async () => ({ ok: true, data: { ok: true } })),
    end: vi.fn(async () => ({ ok: true, data: { ok: true } })),
    ...over,
  }) as unknown as ConsultationClient;
const renderFor = (c: ConsultationClient, side: "patient" | "doctor", initial = state()) =>
  renderHook(() => useConsultation({ client: c, initial, side })).result;
const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("useConsultation", () => {
  it("keeps the patient waiting until the doctor admits", async () => {
    const c = client({
      join: vi
        .fn()
        .mockResolvedValueOnce(WAIT)
        .mockResolvedValueOnce(WAIT)
        .mockResolvedValue(READY),
    });
    const r = renderFor(c, "patient");
    await act(() => r.current.join());
    expect(r.current.phase).toBe("waiting");
    expect(r.current.pass).toBeNull();
    await tick(5000);
    expect(r.current.phase).toBe("waiting");
    await tick(5000);
    expect(r.current.phase).toBe("call");
    expect(r.current.pass).toEqual({ url: "wss://x", token: "t" });
  });
  it("keeps waiting through a network problem, and stops when the call is over", async () => {
    const c = client({
      join: vi
        .fn()
        .mockResolvedValueOnce(WAIT)
        .mockResolvedValueOnce({ ok: false, error: "unavailable" })
        .mockResolvedValue({ ok: false, error: "ended" }),
      state: vi.fn(async () => ({ ok: true, data: state({ status: "ended" }) })),
    });
    const r = renderFor(c, "patient");
    await act(() => r.current.join());
    await tick(5000);
    expect(r.current).toMatchObject({ phase: "waiting", error: "unavailable" });
    await tick(5000);
    expect(r.current.phase).toBe("ended");
    const asked = vi.mocked(c.join).mock.calls.length;
    await tick(20_000);
    expect(c.join).toHaveBeenCalledTimes(asked);
  });
  it("stays in the lobby with the reason when it is too early", async () => {
    const r = renderFor(
      client({ join: vi.fn(async () => ({ ok: false, error: "too_early" })) }),
      "patient",
    );
    await act(() => r.current.join());
    expect(r.current).toMatchObject({ phase: "lobby", error: "too_early" });
  });
  it("shows the doctor who is waiting, admits and ends", async () => {
    const c = client({
      join: vi.fn(async () => READY),
      state: vi.fn(async () => ({ ok: true, data: state({ patientWaiting: true }) })),
    });
    const r = renderFor(c, "doctor");
    await act(() => r.current.join());
    await tick(5000);
    expect(r.current.state.patientWaiting).toBe(true);
    await act(() => r.current.admit());
    expect(c.admit).toHaveBeenCalledOnce();
    await act(() => r.current.end());
    expect(r.current).toMatchObject({ phase: "ended", pass: null });
  });
  it("stays in the call when ending was refused", async () => {
    const r = renderFor(
      client({
        join: vi.fn(async () => READY),
        end: vi.fn(async () => ({ ok: false, error: "too_early" })),
      }),
      "doctor",
    );
    await act(() => r.current.join());
    await act(() => r.current.end());
    expect(r.current).toMatchObject({ phase: "call", error: "too_early" });
  });
  it("leaves the call when a check-in says it is over, and can come back after leaving", async () => {
    const c = client({ join: vi.fn(async () => READY) });
    const r = renderFor(c, "patient");
    await act(() => r.current.join());
    act(() => r.current.leave());
    expect(r.current).toMatchObject({ phase: "left", pass: null });
    await act(() => r.current.join());
    expect(r.current.phase).toBe("call");
    vi.mocked(c.checkIn).mockResolvedValueOnce({ ok: true, data: { ended: true } });
    await act(() => r.current.checkIn({ connection: "PA_1", camera: true, microphone: true }));
    expect(r.current.phase).toBe("ended");
  });
  it.each([READY, WAIT])("ignores a late answer after leaving the waiting room", async (late) => {
    let answer: (v: unknown) => void = () => undefined;
    const c = client({
      join: vi
        .fn()
        .mockResolvedValueOnce(WAIT)
        .mockImplementation(() => new Promise((resolve) => (answer = resolve))),
    });
    const r = renderFor(c, "patient");
    await act(() => r.current.join());
    await tick(5000);
    act(() => r.current.leave());
    await act(async () => answer(late));
    expect(r.current.phase).toBe("left");
    expect(r.current.pass).toBeNull();
  });
});
