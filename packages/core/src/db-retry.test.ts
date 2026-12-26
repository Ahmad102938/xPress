import { describe, expect, it, vi } from "vitest";
import { isBusy, withOneRetry, type RpcResult } from "./db-retry";

const ok: RpcResult = { data: { id: "x" }, error: null };
const busy = (code: string): RpcResult => ({
  data: null,
  error: { message: "deadlock detected", code },
});

describe("withOneRetry (BP0a B5)", () => {
  it.each(["40P01", "55P03", "57014"])(
    "retries once after %s, then returns the second answer",
    async (code) => {
      const call = vi
        .fn<() => Promise<RpcResult>>()
        .mockResolvedValueOnce(busy(code))
        .mockResolvedValueOnce(ok);
      const pause = vi.fn<(ms: number) => Promise<void>>(async () => {});
      await expect(withOneRetry(call, pause, () => 0.5)).resolves.toBe(ok);
      expect(call).toHaveBeenCalledTimes(2);
      expect(pause).toHaveBeenCalledWith(250);
    },
  );

  it("does not retry other errors or successes", async () => {
    for (const answer of [ok, { data: null, error: { message: "slot_taken", code: "P0001" } }]) {
      const call = vi.fn<() => Promise<RpcResult>>().mockResolvedValue(answer);
      await withOneRetry(call, async () => {});
      expect(call).toHaveBeenCalledTimes(1);
    }
  });

  it("retries at most once", async () => {
    const call = vi.fn<() => Promise<RpcResult>>().mockResolvedValue(busy("40P01"));
    const result = await withOneRetry(call, async () => {});
    expect(call).toHaveBeenCalledTimes(2);
    expect(isBusy(result.error)).toBe(true);
  });

  it("pauses between 100 and 400 ms", async () => {
    for (const r of [0, 0.999]) {
      const pause = vi.fn<(ms: number) => Promise<void>>(async () => {});
      await withOneRetry(
        vi
          .fn<() => Promise<RpcResult>>()
          .mockResolvedValueOnce(busy("40P01"))
          .mockResolvedValue(ok),
        pause,
        () => r,
      );
      const ms = pause.mock.calls[0]?.[0] as number;
      expect(ms).toBeGreaterThanOrEqual(100);
      expect(ms).toBeLessThan(400);
    }
  });
});
