import type { StaffPermission } from "@acurexpress/core";

/** Sidebar items and the permission each needs (docs/specs/admin-foundation.md §9.6). */
export type NavKey =
  | "dashboard"
  | "queueShop"
  | "queueClinic"
  | "queueDoctor"
  | "listings"
  | "consultations"
  | "appointments"
  | "staff"
  | "roles"
  | "audit"
  | "settlements"
  | "reviews"
  | "offers";
export type NavGroup = "overview" | "partners" | "administration";

export const NAV_GROUPS: readonly NavGroup[] = ["overview", "partners", "administration"];

export const NAV_ITEMS: ReadonlyArray<{
  key: NavKey;
  href: string;
  permission: StaffPermission;
  /** Shown when the caller has `permission` or any of these (L1: Listings spans every partner type). */
  anyOf?: readonly StaffPermission[];
  group: NavGroup;
}> = [
  { key: "dashboard", href: "/", permission: "dashboard.view", group: "overview" },
  { key: "queueShop", href: "/queues/shop", permission: "partner.shop.read", group: "partners" },
  {
    key: "queueClinic",
    href: "/queues/clinic",
    permission: "partner.clinic.read",
    group: "partners",
  },
  {
    key: "queueDoctor",
    href: "/queues/doctor",
    permission: "partner.doctor.read",
    group: "partners",
  },
  // Clinic visits (C7a), also a tab inside Clinics.
  {
    key: "appointments",
    href: "/clinics/appointments",
    permission: "partner.clinic.read",
    group: "partners",
  },
  {
    key: "listings",
    href: "/listings",
    permission: "partner.shop.read",
    anyOf: ["partner.clinic.read", "partner.doctor.read"],
    group: "partners",
  },
  // VID1: online consultations, times and results only.
  {
    key: "consultations",
    href: "/consultations",
    permission: "partner.doctor.read",
    group: "partners",
  },
  // DP4: patient reviews of doctors, read by HCQ before they are public.
  { key: "reviews", href: "/reviews", permission: "review.moderate", group: "partners" },
  { key: "staff", href: "/staff", permission: "staff.read", group: "administration" },
  { key: "roles", href: "/staff/roles", permission: "staff.read", group: "administration" },
  { key: "audit", href: "/audit", permission: "audit.read", group: "administration" },
  // C8a: weekly clinic statements (Super Admin until a Finance role exists).
  {
    key: "settlements",
    href: "/settlements",
    permission: "settings.manage",
    group: "administration",
  },
  // OF1: discounts on clinic visits, paid for by HCQ.
  { key: "offers", href: "/offers", permission: "offers.manage", group: "administration" },
];

/** Only the items the caller has the permission for (S3/S4: union over active roles). */
export function navFor(permissions: readonly string[]) {
  return NAV_ITEMS.filter(
    (item) =>
      permissions.includes(item.permission) ||
      (item.anyOf ?? []).some((permission) => permissions.includes(permission)),
  );
}

/** The caller's items grouped by section, empty sections left out. */
export function navGroupsFor(permissions: readonly string[]) {
  const items = navFor(permissions);
  return NAV_GROUPS.map((group) => ({
    group,
    items: items.filter((item) => item.group === group),
  })).filter((section) => section.items.length > 0);
}

/** True when `href` is the page the visitor is on (Staff does not light up on Roles). */
export function isCurrentPath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  if (href === "/staff")
    return (
      pathname === "/staff" ||
      (pathname.startsWith("/staff/") && !pathname.startsWith("/staff/roles"))
    );
  // Shop profiles and change requests belong to the shop queue (docs/specs/shop-partner-p1.md §13.1, U8).
  if (href === "/queues/shop" && (pathname === "/shops" || pathname.startsWith("/shops/")))
    return true;
  // C2b-2: the Clinics area belongs to the clinic queue.
  // Appointments has its own menu item, so it does not also light up Clinics.
  if (href === "/queues/clinic" && pathname.startsWith("/clinics/appointments")) return false;
  if (href === "/queues/clinic" && (pathname === "/clinics" || pathname.startsWith("/clinics/")))
    return true;
  // C3a: the Doctors area belongs to the doctor queue.
  if (href === "/queues/doctor" && (pathname === "/doctors" || pathname.startsWith("/doctors/")))
    return true;
  return pathname === href || pathname.startsWith(`${href}/`);
}
