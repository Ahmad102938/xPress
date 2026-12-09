import { describe, expect, it } from "vitest";
import { alertHref, bellNumber, isAlertKind } from "./format";

describe("alerts (P2 §5.1)", () => {
  it("shows no number at zero, the count up to nine, then 9+", () => {
    expect(bellNumber(0)).toBeNull();
    expect(bellNumber(3)).toBe("3");
    expect(bellNumber(9)).toBe("9");
    expect(bellNumber(10)).toBe("9+");
  });
  it("leads change items to the change requests card and profile items to the shop page", () => {
    expect(alertHref({ kind: "change_escalated", partner_id: "p" })).toBe(
      "/shops/p#change-requests",
    );
    expect(alertHref({ kind: "profile_submitted", partner_id: "p" })).toBe("/shops/p");
  });
  it("knows exactly the four kinds", () => {
    expect(
      ["change_requested", "profile_submitted", "change_escalated", "profile_escalated"].every(
        isAlertKind,
      ),
    ).toBe(true);
    expect(isAlertKind("anything_else")).toBe(false);
  });
});
