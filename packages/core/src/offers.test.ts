import { describe, expect, it } from "vitest";
import { keptDiscount, publicOfferSchema, visitBookInput, visitOfferInput } from "./offers";

describe("keptDiscount", () => {
  // The same cases as visit_move_internal: the old discount, half the fee in whole rupees, never the whole fee.
  it.each([
    [10000, 50000, 10000],
    [10000, 15000, 7500],
    [10000, 15100, 7500],
    [10000, 100, 0],
    [0, 50000, 0],
  ])("%i off a fee of %i keeps %i", (discount, fee, kept) => {
    expect(keptDiscount(discount, fee)).toBe(kept);
  });
});

const visit = {
  clinicReference: "CLN-AAAAAA",
  doctorReference: "DOC-AAAAAA",
  startsAt: "2026-12-30T10:00:00Z",
};
describe("inputs", () => {
  it("take an offer only with its reference and a real discount", () => {
    const book = {
      ...visit,
      profileId: "7f0c1a52-6f5e-4a55-9d3a-0f6d2f1f2a11",
      expectedFeePaise: 50000,
    };
    const ok = (offer: unknown) => visitBookInput.safeParse({ ...book, offer }).success;
    expect(visitBookInput.safeParse(book).success).toBe(true);
    expect(ok({ reference: "OFR-ABCD23", discountPaise: 10000 })).toBe(true);
    expect(ok({ reference: "OFR-ABCD23", discountPaise: 0 })).toBe(false);
    expect(ok({ reference: "WELCOME", discountPaise: 10000 })).toBe(false);
  });
  it("trim a code and refuse a very long one", () => {
    expect(visitOfferInput.parse({ ...visit, code: " save100 " }).code).toBe("save100");
    expect(visitOfferInput.safeParse({ ...visit, code: "x".repeat(41) }).success).toBe(false);
  });
  it("drop anything the public should not see of an offer", () => {
    const offer = publicOfferSchema.parse({
      reference: "OFR-ABCD23",
      kind: "automatic",
      title_en: "100 off",
      title_hi: "100 off",
      ends_at: "2027-01-10T00:00:00Z",
      budget_paise: 1,
    });
    expect(offer).not.toHaveProperty("budget_paise");
    expect(offer.first_visit_only).toBe(false);
  });
});
