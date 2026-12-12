import { describe, expect, it } from "vitest";
import { company, displayValue, hidesPlaceholders } from "./company";

const placeholder = company.partnerSupport.email;

describe("support placeholders (T5 §10, C1 S6)", () => {
  it("show outside production, hide in production (T5 rule)", () => {
    expect(displayValue(placeholder, { VERCEL_ENV: "preview" })).toBe(placeholder);
    expect(displayValue(placeholder, { VERCEL_ENV: "production" })).toBeNull();
  });
  it("never show inside a real clinic or doctor workspace", () => {
    expect(
      displayValue(placeholder, { VERCEL_ENV: "preview" }, { realWorkspace: true }),
    ).toBeNull();
    expect(displayValue(placeholder, {}, { realWorkspace: true })).toBeNull();
  });
  it("real values always show", () => {
    expect(displayValue("help@example.test", {}, { realWorkspace: true })).toBe(
      "help@example.test",
    );
  });
  it("applies to real clinics and doctors only, not shops or samples", () => {
    expect(hidesPlaceholders({ sample: false, type: "clinic" })).toBe(true);
    expect(hidesPlaceholders({ sample: false, type: "doctor" })).toBe(true);
    expect(hidesPlaceholders({ sample: false, type: "shop" })).toBe(false);
    expect(hidesPlaceholders({ sample: true, type: "clinic" })).toBe(false);
  });
});
