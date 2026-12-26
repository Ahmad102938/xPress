import { describe, expect, it } from "vitest";
import { foldOpen, parseFoldPrefs, writeFoldPref } from "./fold-pref";

describe("fold preferences", () => {
  it("parses saved choices and ignores anything malformed", () => {
    expect(parseFoldPrefs("setup:c,today:o,BAD:c,x:z,:o,banner-approved:c")).toEqual({
      setup: false,
      today: true,
      "banner-approved": false,
    });
    expect(parseFoldPrefs(undefined)).toEqual({});
  });
  it("falls back to the default when there is no choice", () => {
    expect(foldOpen({}, "setup", true)).toBe(true);
    expect(foldOpen({ setup: false }, "setup", true)).toBe(false);
  });
  it("writes one choice, replacing an older one for the same section", () => {
    expect(writeFoldPref({ setup: false, today: true }, "setup", true)).toBe("today:o,setup:o");
  });
  it("keeps the cookie small", () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`s${i}`, true]));
    expect(writeFoldPref(many, "last", false).split(",")).toHaveLength(24);
  });
  it("refuses an id the parser would drop", () => {
    expect(() => writeFoldPref({}, "Bad Id", true)).toThrow();
  });
});
