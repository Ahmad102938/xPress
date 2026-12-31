// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, guard, flags } = vi.hoisted(() => ({
  rpc: vi.fn(),
  guard: vi.fn(),
  flags: { clinicBooking: true, offers: true },
}));
vi.mock("@acurexpress/core", async (original) => ({
  ...(await original<object>()),
  getFlags: () => flags,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/auth/server/profile-guard", () => ({ profileGuard: guard }));

const { applyVisitOffer, bookAppointment, rescheduleAppointment } = await import("./actions");

/** OF1: which database function is asked, and what a flag that is off refuses. Synthetic data. */
const visit = {
  clinicReference: "CLN-AAAAAA",
  doctorReference: "DOC-AAAAAA",
  startsAt: "2026-12-30T10:00:00Z",
};
const id = "7f0c1a52-6f5e-4a55-9d3a-0f6d2f1f2a11";
const book = { ...visit, profileId: id, expectedFeePaise: 50000 };
const offer = { reference: "OFR-ABCD23", discountPaise: 10000 };
const booked = { data: { id, reference: "APT-TEST2345" }, error: null };
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(flags, { clinicBooking: true, offers: true });
  guard.mockResolvedValue({ ok: true, supabase: { rpc }, userId: "u1" });
  rpc.mockResolvedValue(booked);
});

describe("bookAppointment", () => {
  it("books with the offer and the discount that were shown", async () => {
    expect((await bookAppointment({ ...book, offer })).ok).toBe(true);
    expect(rpc).toHaveBeenCalledExactlyOnceWith(
      "book_clinic_visit",
      expect.objectContaining({
        p_expected_fee_paise: 50000,
        p_offer_reference: "OFR-ABCD23",
        p_expected_discount_paise: 10000,
      }),
    );
  });
  it("without an offer asks exactly what it did before", async () => {
    await bookAppointment(book);
    expect(rpc.mock.calls[0]![0]).toBe("book_clinic_appointment");
    expect(rpc.mock.calls[0]![1]).not.toHaveProperty("p_offer_reference");
  });
  it("passes a changed offer on, and refuses one while offers are off", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "offer_changed" } });
    expect(await bookAppointment({ ...book, offer })).toEqual({
      ok: false,
      error: "offer_changed",
    });
    rpc.mockClear();
    flags.offers = false;
    expect(await bookAppointment({ ...book, offer })).toEqual({
      ok: false,
      error: "offer_changed",
    });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("rescheduleAppointment", () => {
  const move = { id, startsAt: visit.startsAt, expectedFeePaise: 50000 };
  it.each([[10000], [0]])(
    "keeps a discount of %i, even while offers are off",
    async (discountPaise) => {
      flags.offers = false;
      await rescheduleAppointment({ ...move, discountPaise });
      expect(rpc).toHaveBeenCalledExactlyOnceWith("move_my_visit", {
        p_id: id,
        p_starts_at: visit.startsAt,
        p_expected_fee_paise: 50000,
        p_expected_discount_paise: discountPaise,
      });
    },
  );
  it("moves a visit without an offer as before", async () => {
    await rescheduleAppointment(move);
    expect(rpc.mock.calls[0]![0]).toBe("reschedule_my_appointment");
  });
});

describe("applyVisitOffer", () => {
  it("returns the database's price and a refusal", async () => {
    rpc.mockResolvedValue({
      data: { fee_paise: 50000, discount_paise: 0, to_pay_paise: 50000, refused: "used_up" },
      error: null,
    });
    expect(await applyVisitOffer({ ...visit, code: " TEST100 " })).toMatchObject({
      ok: true,
      price: { toPayPaise: 50000, refused: "used_up" },
    });
    expect(rpc.mock.calls[0]![1]).toMatchObject({ p_code: "TEST100" });
  });
  it.each([
    ["offers are off", () => void (flags.offers = false)],
    ["booking is off", () => void (flags.clinicBooking = false)],
    ["nobody is signed in", () => guard.mockResolvedValue({ ok: false })],
  ])("asks nothing when %s", async (_label, arrange) => {
    arrange();
    expect(await applyVisitOffer({ ...visit, code: null })).toEqual({ ok: false });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("never passes a database message on", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "secret detail" } });
    expect(await applyVisitOffer({ ...visit, code: null })).toEqual({ ok: false });
  });
});
