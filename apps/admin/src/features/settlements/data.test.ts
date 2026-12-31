import { describe, expect, it } from "vitest";
import { csvCell, finishedWeeks, istToday, parseSettlementVisits, settlementCsv } from "./data";

describe("settlements data (C8a)", () => {
  it("lists finished Mondays in IST, newest first", () => {
    // Monday 2026-12-14 01:00 IST is still Sunday in UTC.
    const weeks = finishedWeeks(2, new Date("2026-12-13T19:30:00Z"));
    expect(weeks).toEqual(["2026-12-07", "2026-11-30"]);
    expect(istToday(new Date("2026-12-13T19:30:00Z"))).toBe("2026-12-14");
  });
  it("neutralises spreadsheet formulas and quotes", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell('A "b"')).toBe(`"A ""b"""`);
  });
  it("reads visits, and treats an unknown state as already issued (OF1)", () => {
    const raw = { id: "v1", status: "completed", fee_paise: 50000, discount_paise: 10000 };
    expect(parseSettlementVisits([raw, { ...raw, status: "cancelled" }, null])).toHaveLength(1);
    expect(parseSettlementVisits([raw])[0]?.issued).toBe(true);
    expect(parseSettlementVisits([{ ...raw, issued: false }])[0]?.issued).toBe(false);
  });
  it("writes rupees with two decimals and no patient fields", () => {
    const csv = settlementCsv({
      weekStart: "2026-11-30",
      canIssue: true,
      feeBps: 1000,
      rows: [
        {
          clinic: { id: "x", reference: "CLN-AAAA", name: "Test Clinic" },
          visits: 3,
          unmarked: 1,
          noShows: 0,
          feesPaise: 100000,
          feeBps: 1000,
          platformFeePaise: 10000,
          offersPaise: 30000,
          unmarkedOffersPaise: 0,
          adjustmentsPaise: -500,
          amountDuePaise: 20500,
          dueTo: "partner",
          statement: null,
        },
      ],
    });
    expect(csv).toContain(`"1000.00"`);
    expect(csv).toContain(`"100.00"`);
    // OF1: HCQ owes this clinic; never written as money the clinic owes. A negative correction stays a number.
    expect(csv).toContain(`"300.00","0.00","-5.00","0.00","205.00"`);
    expect(csv.toLowerCase()).not.toMatch(/patient|phone/);
  });
});
