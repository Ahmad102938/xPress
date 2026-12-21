import { describe, expect, it } from "vitest";
import { csvCell, finishedWeeks, istToday, settlementCsv } from "./data";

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
          amountDuePaise: 10000,
          statement: null,
        },
      ],
    });
    expect(csv).toContain(`"1000.00"`);
    expect(csv).toContain(`"100.00"`);
    expect(csv.toLowerCase()).not.toMatch(/patient|phone/);
  });
});
