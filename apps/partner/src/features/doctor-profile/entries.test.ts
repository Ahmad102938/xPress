import { describe, expect, it } from "vitest";
import { checkEntries, emptyEntry, entryYears, toEntryValues } from "./entries";

const e = (over: Partial<ReturnType<typeof emptyEntry>>) => ({
  ...emptyEntry(),
  title: "MBBS",
  place: "Test College",
  end: "2009",
  ...over,
});

describe("DP1 entries", () => {
  it("education needs a completion year; the start year is optional", () => {
    expect(checkEntries("education", [e({})], 2026)).toEqual({});
    expect(checkEntries("education", [e({ end: "" })], 2026)).toEqual({
      "education.0.end": "year",
    });
  });
  it("experience needs a start year; a current job has no end year", () => {
    expect(checkEntries("experience", [e({ end: "", current: true })], 2026)).toEqual({
      "experience.0.start": "year",
    });
    expect(
      checkEntries("experience", [e({ start: "2015", end: "", current: true })], 2026),
    ).toEqual({});
  });
  it.each([
    [{ end: "2027" }, "education.0.end", "year"],
    [{ end: "1939" }, "education.0.end", "year"],
    [{ start: "2010", end: "2009" }, "education.0.end", "endBeforeStart"],
    [{ title: "M" }, "education.0.title", "title"],
    [{ place: "Call 98000 00000" }, "education.0.place", "wording"],
    [{ title: "HCQ certified" }, "education.0.title", "wording"],
  ])("refuses %o", (over, field, error) => {
    expect(checkEntries("education", [e(over)], 2026)).toEqual({ [field]: error });
  });
  it("round-trips the saved values", () => {
    const [v] = toEntryValues(
      [{ title: "Consultant", place: "Test Clinic", startYear: 2015, endYear: null }],
      "experience",
    );
    expect(v?.current).toBe(true);
    expect(entryYears(v!)).toEqual({ startYear: 2015, endYear: null });
  });
});
