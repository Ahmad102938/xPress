import { describe, expect, it } from "vitest";
import { verificationPeriod } from "./verification-period";

describe("verificationPeriod (UI-R1 §9)", () => {
  it("counts whole months and the share left", () => {
    const p = verificationPeriod("2027-12-07", "2026-12-27", "2026-12-07")!;
    expect(p.monthsLeft).toBe(11);
    expect(p.tone).toBe("ok");
    expect(p.remaining).toBeGreaterThan(0.9);
    expect(p.remaining).toBeLessThan(1);
  });

  it("turns amber at exactly two months and stays ok one day before", () => {
    expect(verificationPeriod("2027-02-27", "2026-12-27")!.tone).toBe("soon");
    expect(verificationPeriod("2027-02-28", "2026-12-27")!.tone).toBe("ok");
    expect(verificationPeriod("2027-02-27", "2026-12-27")!.monthsLeft).toBe(2);
  });

  it("counts days in the last month, 0 on the last valid day", () => {
    const p = verificationPeriod("2027-01-10", "2026-12-27")!;
    expect(p.monthsLeft).toBe(0);
    expect(p.daysLeft).toBe(14);
    expect(verificationPeriod("2026-12-27", "2026-12-27")!).toMatchObject({
      daysLeft: 0,
      tone: "soon",
    });
  });

  it("is expired the day after the last valid day, with nothing left", () => {
    expect(verificationPeriod("2026-12-26", "2026-12-27")).toMatchObject({
      daysLeft: -1,
      monthsLeft: 0,
      remaining: 0,
      tone: "expired",
    });
  });

  it("shows a full bar when the start is unknown, and refuses bad dates", () => {
    expect(verificationPeriod("2027-12-07", "2026-12-27")!.remaining).toBe(1);
    expect(verificationPeriod("soon", "2026-12-27")).toBeNull();
  });
});
