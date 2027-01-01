import { describe, expect, it } from "vitest";
import { isCurrentPath, navFor, navGroupsFor } from "./nav";

const keys = (permissions: string[]) => navFor(permissions).map((item) => item.key);

describe("navFor (§9.6): only items the permissions allow", () => {
  it("super_admin sees everything", () => {
    expect(
      keys([
        "dashboard.view",
        "partner.shop.read",
        "partner.clinic.read",
        "partner.doctor.read",
        "staff.read",
        "audit.read",
      ]),
    ).toEqual([
      "dashboard",
      "queueShop",
      "queueClinic",
      "queueDoctor",
      "appointments",
      "listings",
      "consultations",
      "staff",
      "roles",
      "audit",
    ]);
  });
  it("ops_admin sees the dashboard and the three queues", () => {
    expect(
      keys([
        "dashboard.view",
        "partner.shop.read",
        "partner.clinic.read",
        "partner.doctor.read",
        "partner.shop.decide",
      ]),
    ).toEqual([
      "dashboard",
      "queueShop",
      "queueClinic",
      "queueDoctor",
      "appointments",
      "listings",
      "consultations",
    ]);
  });
  it.each([
    ["partner.shop.read", "queueShop"],
    ["partner.clinic.read", "queueClinic"],
    ["partner.doctor.read", "queueDoctor"],
  ])("a reviewer with %s sees the dashboard, that queue and Listings (L1)", (permission, queue) => {
    // Clinic reviewers also get Appointments (C7a).
    const extra = permission === "partner.clinic.read" ? ["appointments"] : [];
    // Doctor reviewers also get Consultations (VID1).
    const after = permission === "partner.doctor.read" ? ["consultations"] : [];
    expect(keys(["dashboard.view", permission])).toEqual([
      "dashboard",
      queue,
      ...extra,
      "listings",
      ...after,
    ]);
  });
  it("Listings needs a partner read permission (L1)", () => {
    expect(keys(["dashboard.view", "staff.read"])).not.toContain("listings");
  });
  it("Settlements needs settings.manage (C8a)", () => {
    expect(keys(["dashboard.view", "settings.manage"])).toContain("settlements");
    expect(keys(["dashboard.view", "partner.clinic.read"])).not.toContain("settlements");
  });
  it("Reviews needs review.moderate (DP4)", () => {
    expect(keys(["dashboard.view", "review.moderate"])).toEqual(["dashboard", "reviews"]);
    expect(keys(["dashboard.view", "partner.doctor.decide"])).not.toContain("reviews");
  });
  it("Offers needs offers.manage (OF1)", () => {
    expect(keys(["dashboard.view", "offers.manage"])).toEqual(["dashboard", "offers"]);
    expect(keys(["dashboard.view", "settings.manage"])).not.toContain("offers");
  });
  it("no permissions, no items", () => {
    expect(keys([])).toEqual([]);
  });
});

describe("navGroupsFor: sections in order, empty ones left out", () => {
  it("a shop reviewer gets Overview and Partners only", () => {
    const groups = navGroupsFor(["dashboard.view", "partner.shop.read"]);
    expect(groups.map((g) => g.group)).toEqual(["overview", "partners"]);
    expect(groups[1]?.items.map((i) => i.key)).toEqual(["queueShop", "listings"]);
  });
  it("super_admin gets all three sections", () => {
    const all = [
      "dashboard.view",
      "partner.shop.read",
      "partner.clinic.read",
      "partner.doctor.read",
      "staff.read",
      "audit.read",
    ];
    expect(navGroupsFor(all).map((g) => g.group)).toEqual([
      "overview",
      "partners",
      "administration",
    ]);
  });
});

describe("isCurrentPath", () => {
  it.each([
    ["/", "/", true],
    ["/staff", "/", false],
    ["/staff/123", "/staff", true],
    ["/staff/roles", "/staff", false],
    ["/staff/roles", "/staff/roles", true],
    ["/queues/shop", "/queues/shop", true],
    ["/queues/shopping", "/queues/shop", false],
    // P1 (U8): shop profiles and change requests light up the shop queue item.
    ["/shops", "/queues/shop", true],
    ["/clinics", "/queues/clinic", true],
    ["/doctors", "/queues/doctor", true],
    ["/clinics/0b5e4c1e-0000-4000-8000-000000000000", "/queues/clinic", true],
    ["/shops/changes", "/queues/shop", true],
    ["/shops/0b5e4c1e-0000-4000-8000-000000000000", "/queues/shop", true],
    ["/shopsx", "/queues/shop", false],
    ["/shops", "/queues/clinic", false],
  ])("%s on %s is %s", (pathname, href, expected) => {
    expect(isCurrentPath(pathname, href)).toBe(expected);
  });
});

describe("Appointments menu item", () => {
  it("lights up Appointments, not Clinics, on the appointments page", () => {
    expect(isCurrentPath("/clinics/appointments", "/clinics/appointments")).toBe(true);
    expect(isCurrentPath("/clinics/appointments", "/queues/clinic")).toBe(false);
    expect(isCurrentPath("/clinics/abc", "/queues/clinic")).toBe(true);
  });
  it("needs partner.clinic.read", () => {
    expect(keys(["dashboard.view", "partner.doctor.read"])).not.toContain("appointments");
  });
});
