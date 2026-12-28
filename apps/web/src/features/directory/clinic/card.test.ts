import { describe, expect, it } from "vitest";
import { cardAction, cardDoctor, closedWithoutEnd } from "./card";

/** UI-P1 §6: which action a doctor card offers, from public facts only. 2026-12-28 is a Monday. */
const now = new Date("2026-12-28T09:00:00+05:30");
const week = { "1": [["10:00", "12:00"]] as [string, string][] };
const open = { open: true, closedWithoutEnd: false };

describe("cardAction", () => {
  it.each([
    ["open and bookable", { bookable: true, week }, open, "book"],
    ["switch or flag off", { bookable: true, week }, { ...open, open: false }, "booking_closed"],
    ["not bookable", { bookable: false, week }, open, "not_taking"],
    ["an older database without the fact", { week }, open, "not_taking"],
    ["no timings, even if bookable", { bookable: true }, open, "none"],
    ["empty timings", { bookable: true, week: { "1": [] } }, open, "none"],
    [
      "closed without an end",
      { bookable: true, week },
      { ...open, closedWithoutEnd: true },
      "clinic_closed",
    ],
  ] as const)("%s", (_, doctor, o, expected) => {
    expect(cardAction(doctor as never, o)).toBe(expected);
  });
});

describe("closedWithoutEnd (D4)", () => {
  it("only an open-ended closure already in force", () => {
    expect(closedWithoutEnd({ starts_on: "2026-12-28" }, now)).toBe(true);
    expect(closedWithoutEnd({ starts_on: "2026-12-29" }, now)).toBe(false);
    expect(closedWithoutEnd({ starts_on: "2026-12-28", ends_on: "2027-01-05" }, now)).toBe(false);
    expect(closedWithoutEnd(undefined, now)).toBe(false);
  });
});

describe("cardDoctor", () => {
  it("keeps the registered name and leaves unknown facts out", () => {
    const clinic = { type: "clinic", reference: "CLN-AAAAAA", name: "Test", address: {} } as never;
    const card = cardDoctor({ reference: "DOC-AAAAAA", name: "Asha Test", week }, clinic, {
      open: true,
      now,
    });
    expect(card).toMatchObject({
      name: "Asha Test",
      verified: false,
      qualifications: null,
      years: null,
      languages: [],
      feePaise: null,
      next: { offset: 0, interval: ["10:00", "12:00"] },
      action: "not_taking",
    });
  });
});
