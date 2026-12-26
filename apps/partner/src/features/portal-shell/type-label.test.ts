import { describe, expect, it } from "vitest";
import en from "@/i18n/messages/en.json";
import { consultModeFrom } from "@/portal/types";
import { workspaceTypeLabel } from "./type-label";

const t = (key: string) =>
  key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], en.portal) as string;

describe("consultModeFrom (BP0a B2)", () => {
  it.each([
    [{ consult_mode: "online" }, "online"],
    [{ consult_mode: "at_clinic" }, "at_clinic"],
    [{ consult_mode: "both" }, "both"],
    [{}, "both"],
    [{ consult_mode: "video" }, "both"],
    [null, "both"],
  ])("%j reads as %s", (details, mode) => {
    expect(consultModeFrom(details)).toBe(mode);
  });
});

describe("workspaceTypeLabel (BP0a B2)", () => {
  it("names a doctor by how they consult, never 'Independent doctor'", () => {
    expect(workspaceTypeLabel(t, { type: "doctor", consultMode: "both" })).toBe(
      "Doctor · Online and at a clinic",
    );
    expect(workspaceTypeLabel(t, { type: "doctor", consultMode: "online" })).toBe(
      "Doctor · Online",
    );
    expect(workspaceTypeLabel(t, { type: "doctor", consultMode: "at_clinic" })).toBe(
      "Doctor · At a clinic",
    );
    expect(workspaceTypeLabel(t, { type: "doctor", consultMode: null })).toBe(
      "Doctor · Online and at a clinic",
    );
  });

  it("keeps the shop and clinic names", () => {
    expect(workspaceTypeLabel(t, { type: "shop", consultMode: null })).toBe("Medical shop");
    expect(workspaceTypeLabel(t, { type: "clinic", consultMode: null })).toBe("Clinic");
  });
});
