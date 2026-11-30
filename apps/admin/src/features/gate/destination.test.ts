import { describe, expect, it } from "vitest";
import { resolveAdminDestination } from "./destination";
import { parseStaffState, type ActiveStaff } from "./state";

const active = (permissions: ActiveStaff["permissions"]): ActiveStaff => ({
  state: "active",
  displayName: "Test",
  roles: [],
  permissions,
  idleTimeoutMinutes: 20,
  reasonMinChars: 10,
});

describe("resolveAdminDestination (docs/specs/admin-foundation.md §9.3)", () => {
  const staffPage = { page: "staff" as const, permission: "staff.read" as const };

  it.each([
    ["signed_out", { kind: "redirect", to: "/login" }],
    ["session_invalid", { kind: "sign_out" }],
    ["no_access", { kind: "no_access" }],
    ["invited", { kind: "redirect", to: "/welcome" }],
  ] as const)("%s on a staff page", (state, expected) => {
    expect(resolveAdminDestination({ state }, staffPage)).toEqual(expected);
  });

  it("mfa_required goes to its own page", () => {
    expect(resolveAdminDestination({ state: "mfa_required", displayName: "x" }, staffPage)).toEqual(
      {
        kind: "redirect",
        to: "/mfa-required",
      },
    );
  });

  it("an invitee may open /welcome only", () => {
    expect(resolveAdminDestination({ state: "invited" }, { page: "welcome" })).toEqual({
      kind: "render",
    });
  });

  it("active staff leave /welcome for the dashboard", () => {
    expect(resolveAdminDestination(active(["dashboard.view"]), { page: "welcome" })).toEqual({
      kind: "redirect",
      to: "/",
    });
  });

  it("each role sees only its pages; others are forbidden", () => {
    const shop = active(["dashboard.view", "partner.shop.read", "partner.shop.decide"]);
    expect(
      resolveAdminDestination(shop, { page: "staff", permission: "partner.shop.read" }),
    ).toEqual({ kind: "render" });
    expect(
      resolveAdminDestination(shop, { page: "staff", permission: "partner.clinic.read" }),
    ).toEqual({ kind: "forbidden" });
    expect(resolveAdminDestination(shop, staffPage)).toEqual({ kind: "forbidden" });
    expect(resolveAdminDestination(shop, { page: "staff", permission: "audit.read" })).toEqual({
      kind: "forbidden",
    });
    const admin = active(["dashboard.view", "staff.read", "staff.manage", "audit.read"]);
    expect(resolveAdminDestination(admin, staffPage)).toEqual({ kind: "render" });
  });

  it("an active page with no permission requirement renders", () => {
    expect(resolveAdminDestination(active([]), { page: "staff" })).toEqual({ kind: "render" });
  });
});

describe("parseStaffState fails closed", () => {
  it.each([null, undefined, "x", {}, { state: "superuser" }])("%j is no_access", (raw) => {
    expect(parseStaffState(raw)).toEqual({ state: "no_access" });
  });

  it("reads an active state", () => {
    expect(
      parseStaffState({
        state: "active",
        display_name: "Asha",
        roles: [{ key: "shop_reviewer", label: "Medical Shop Admin" }, "junk"],
        permissions: ["dashboard.view", 3],
        idle_timeout_minutes: 15,
        reason_min_chars: 12,
      }),
    ).toEqual({
      state: "active",
      displayName: "Asha",
      roles: [{ key: "shop_reviewer", label: "Medical Shop Admin" }],
      permissions: ["dashboard.view"],
      idleTimeoutMinutes: 15,
      reasonMinChars: 12,
    });
  });
});
