import { describe, expect, it } from "vitest";
import { isCallPath, isLogoPreviewPath } from "./proxy";

// C2b-3c, S-UI1c (docs/specs/shop-logo-everywhere.md D-2): storage images are allowed only on the clinic
// profile (its signed previews). Shop logos load from the same-origin /api/logo route instead.
describe("isLogoPreviewPath", () => {
  it.each(["/w/abc/clinic/profile", "/w/abc/clinic/profile/"])("allows %s", (path) =>
    expect(isLogoPreviewPath(path)).toBe(true),
  );
  it.each([
    "/w/abc/shop/profile",
    "/w/abc/shop",
    "/w/abc/shop/hours",
    "/w/abc/documents",
    "/w/abc/clinic",
    "/onboarding",
  ])("refuses %s", (path) => expect(isLogoPreviewPath(path)).toBe(false));
});

// VID1 (docs/specs/consult-video-livekit.md §8): only the doctor's call page reaches the video provider.
describe("isCallPath", () => {
  it("is one consultation's page only", () => {
    expect(isCallPath("/w/abc/doctor/consultations/online/id")).toBe(true);
    for (const path of [
      "/w/abc/doctor/consultations/online",
      "/w/abc/doctor/consultations",
      "/w/abc/clinic/online/id",
    ])
      expect(isCallPath(path)).toBe(false);
  });
});
