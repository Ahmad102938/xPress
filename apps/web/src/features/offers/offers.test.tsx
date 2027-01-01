import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { HomeOffers } from "./home-offers";
import { offerSaving } from "./saving";
import { loadVisitOffers, parseVisitPrice } from "./price";

/** OF1: reading prices from the database and the Home row. Synthetic data. */
const offer = {
  reference: "OFR-ABCD23",
  kind: "code",
  code: "TEST100",
  title_en: "Test 100 off",
  title_hi: "टेस्ट 100 की छूट",
  amount_paise: 10000,
  first_visit_only: true,
  min_fee_paise: 30000,
  ends_at: "2027-01-10T18:29:00Z",
};
const lines = { fee_paise: 50000, discount_paise: 10000, to_pay_paise: 40000, offer };

describe("parseVisitPrice", () => {
  it("reads the lines and a refusal", () => {
    expect(parseVisitPrice({ ...lines, reserved: true, refused: "min_fee" })).toMatchObject({
      toPayPaise: 40000,
      offer: { reference: "OFR-ABCD23" },
      reserved: true,
      refused: "min_fee",
      betterKept: false,
    });
    expect(parseVisitPrice({ ...lines, refused: "something_new" })?.refused).toBe("not_valid");
  });
  it.each([
    ["nothing", null],
    ["lines that do not add up", { ...lines, to_pay_paise: 45000 }],
    ["a free visit", { ...lines, discount_paise: 50000, to_pay_paise: 0 }],
    ["a discount without its offer", { ...lines, offer: null }],
    ["text for a number", { ...lines, fee_paise: "50000" }],
  ])("refuses %s", (_label, raw) => expect(parseVisitPrice(raw)).toBeNull());
});

describe("loadVisitOffers", () => {
  const load = (answer: unknown) =>
    loadVisitOffers({ rpc: async () => answer } as never, "CLN-AAAAAA", "DOC-AAAAAA");
  it("keeps only codes it can read", async () => {
    const read = await load({
      data: { ...lines, accepting: true, codes: [offer, { ...offer, code: undefined }, "x"] },
      error: null,
    });
    expect(read).toMatchObject({ accepting: true, codes: [{ code: "TEST100" }] });
    expect(read?.codes).toHaveLength(1);
  });
  it("is null on an error, so booking goes on at the fee", async () => {
    expect(await load({ data: null, error: { code: "PGRST202" } })).toBeNull();
  });
});

describe("offerSaving", () => {
  it("promises a full amount only when every allowed fee gives it", () => {
    expect(offerSaving({ amount_paise: 10000, min_fee_paise: 30000 })).toEqual({
      paise: 10000,
      upTo: false,
    });
    expect(offerSaving({ amount_paise: 20000, min_fee_paise: 30000 })?.upTo).toBe(true);
    expect(offerSaving({ amount_paise: 10000 })?.upTo).toBe(true);
    expect(offerSaving({ percent: 20, max_discount_paise: 15000 })).toMatchObject({
      percent: 20,
      paise: 15000,
    });
    expect(offerSaving({})).toBeNull();
  });
});

describe("HomeOffers", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (body: unknown, status = 200) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(body, { status })),
    );
  it("states the offer, its code, its conditions and its end date", async () => {
    answer({ offers: [offer] });
    renderWithIntl(<HomeOffers />);
    expect(await screen.findByRole("heading", { name: "Test 100 off" })).toBeInTheDocument();
    expect(screen.getByText("₹100 off")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Copy code TEST100/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Book a visit/ })).toHaveAttribute("href", "/clinics");
    // Who funds an offer is between HCQ and the clinic.
    expect(screen.getByTestId("home-offers")).not.toHaveTextContent(/HCQ|pays/);
    expect(
      screen.getByText(
        /^First visit only · Fee ₹300 or more · Until .*10.*2027 · At clinics that take part$/,
      ),
    ).toBeInTheDocument();
  });
  it("speaks Hindi", async () => {
    answer({ offers: [offer] });
    renderWithIntl(<HomeOffers />, { locale: "hi" });
    expect(await screen.findByRole("heading", { name: offer.title_hi })).toBeInTheDocument();
  });
  it.each([
    ["no offers", { offers: [] }, 200],
    ["an error", { error: "unavailable" }, 503],
  ])("shows nothing for %s", async (_label, body, status) => {
    answer(body, status);
    renderWithIntl(<HomeOffers />);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.queryByTestId("home-offers")).toBeNull();
  });
});
