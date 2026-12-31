import { describe, expect, it, vi } from "vitest";
import { changes } from "./data";

vi.mock("@acurexpress/db/server", () => ({ createClient: vi.fn() }));

const change = (over: object) => ({
  id: "c",
  status: "pending",
  proposed: {},
  current: {},
  ...over,
});

describe("DP1 doctor change requests", () => {
  it("reads education lists and the database's verdict on the badge", () => {
    const [c] = changes([
      change({
        kind: "education",
        proposed: { entries: [{ degree: "MBBS", institution: "Test College", end_year: 2009 }] },
        current: { entries: [] },
        ends_verification: false,
      }),
    ]);
    expect(c?.proposedEntries).toEqual([
      { title: "MBBS", place: "Test College", startYear: null, endYear: 2009 },
    ]);
    expect(c?.currentEntries).toEqual([]);
    expect(c?.endsVerification).toBe(false);
  });
  it("assumes the badge ends when the database does not say", () => {
    expect(changes([change({ kind: "registration" })])[0]?.endsVerification).toBe(true);
    expect(changes([change({ kind: "consult_mode" })])[0]?.endsVerification).toBe(false);
  });
  it("drops unknown kinds", () => {
    expect(changes([change({ kind: "other" })])).toEqual([]);
  });
});
