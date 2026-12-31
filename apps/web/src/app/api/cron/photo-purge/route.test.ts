// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PURGE_BATCH, runPhotoPurge } from "./purge";

const claim = vi.fn();
const remove = vi.fn();
const complete = vi.fn();
const claimDoctor = vi.fn();
const completeDoctor = vi.fn();
vi.mock("@acurexpress/db", () => ({ hasSupabaseEnv: () => true }));
vi.mock("@acurexpress/db/admin", () => ({
  claimClinicPhotoPurge: (n: number) => claim(n),
  removePhotoObjects: (p: string[]) => remove(p),
  completeClinicPhotoPurge: (id: string) => complete(id),
  claimDoctorPhotoPurge: (n: number) => claimDoctor(n),
  completeDoctorPhotoPurge: (id: string) => completeDoctor(id),
}));
vi.spyOn(console, "info").mockImplementation(() => {});

const { GET } = await import("./route");
const call = (authorization?: string) =>
  GET(
    new Request("http://localhost/api/cron/photo-purge", {
      headers: authorization ? { authorization } : {},
    }),
  );
const rows = (n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => ({ photoId: `p${from + i}`, path: `u/f${from + i}.jpg` }));

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "test-cron-secret");
  remove.mockResolvedValue(undefined);
  complete.mockResolvedValue(undefined);
  claimDoctor.mockResolvedValue([]);
  completeDoctor.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

describe("GET /api/cron/photo-purge (C11 §6.2)", () => {
  it.each([[undefined], ["Bearer wrong"], ["test-cron-secret"]])(
    "rejects a missing or wrong secret (%s) and deletes nothing",
    async (header) => {
      expect((await call(header)).status).toBe(401);
      expect(claim).not.toHaveBeenCalled();
    },
  );
  it("deletes the leased files, then completes each photo; counts only", async () => {
    claim.mockResolvedValueOnce(rows(2));
    const res = await call("Bearer test-cron-secret");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, purged: 2, failed: 0 });
    expect(remove).toHaveBeenCalledWith(["u/f0.jpg", "u/f1.jpg"]);
    expect(complete.mock.calls.map((c) => c[0])).toEqual(["p0", "p1"]);
  });
  it("DP1: also purges doctor photos, even when the clinic claim fails", async () => {
    claim.mockRejectedValue(new Error("boom"));
    claimDoctor.mockResolvedValueOnce([{ photoId: "d0", path: "u/d0.jpg" }]);
    const res = await call("Bearer test-cron-secret");
    expect(remove).toHaveBeenCalledWith(["u/d0.jpg"]);
    expect(completeDoctor).toHaveBeenCalledWith("d0");
    expect(res.status).toBe(500);
  });
  it("500 without detail when the claim fails", async () => {
    claim.mockRejectedValue(new Error("boom"));
    const res = await call("Bearer test-cron-secret");
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false });
  });
});

describe("runPhotoPurge", () => {
  it("never completes a photo whose file could not be deleted (the lease retries later)", async () => {
    claim.mockResolvedValueOnce(rows(3));
    remove.mockRejectedValue(new Error("storage down"));
    expect(await runPhotoPurge({ claim, remove, complete })).toEqual({ purged: 0, failed: 3 });
    expect(complete).not.toHaveBeenCalled();
  });
  it("keeps going past one failed completion", async () => {
    claim.mockResolvedValueOnce(rows(2));
    complete.mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce(undefined);
    expect(await runPhotoPurge({ claim, remove, complete })).toEqual({ purged: 1, failed: 1 });
  });
  it("takes full batches until one is short, at most four", async () => {
    claim
      .mockResolvedValueOnce(rows(PURGE_BATCH))
      .mockResolvedValueOnce(rows(PURGE_BATCH, 50))
      .mockResolvedValueOnce(rows(1, 100));
    expect((await runPhotoPurge({ claim, remove, complete })).purged).toBe(2 * PURGE_BATCH + 1);
    expect(claim).toHaveBeenCalledTimes(3);
    claim.mockReset();
    claim.mockResolvedValue(rows(PURGE_BATCH));
    await runPhotoPurge({ claim, remove, complete });
    expect(claim).toHaveBeenCalledTimes(4);
  });
});
