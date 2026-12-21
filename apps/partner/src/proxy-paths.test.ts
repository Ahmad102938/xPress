import { describe, expect, it } from "vitest";
import { isLogoPreviewPath } from "./proxy";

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
