/**
 * Staff roles and permissions (docs/specs/admin-foundation.md §7.1-7.2). These mirror the M1 seed
 * in supabase/migrations/20261127090600_staff_core.sql, then the later additions the apps use; staff.test.ts checks both directions.
 * Labels and descriptions live only in the database (staff_roles.label); render them from there.
 */

export const STAFF_PERMISSIONS = [
  "dashboard.view",
  "partner.shop.read",
  "partner.shop.decide",
  "partner.clinic.read",
  "partner.clinic.decide",
  "partner.doctor.read",
  "partner.doctor.decide",
  "staff.read",
  "staff.manage",
  "audit.read",
  "settings.manage",
  "review.moderate", // DP4 (20261231090100)
  "offers.manage", // OF1 (20261231110000)
] as const;
export type StaffPermission = (typeof STAFF_PERMISSIONS)[number];

/** Role keys the code refers to. New roles are data; add a key here only when code needs it. */
export const STAFF_ROLE_KEYS = [
  "super_admin",
  "ops_admin",
  "shop_reviewer",
  "clinic_reviewer",
  "doctor_reviewer",
] as const;
export type StaffRoleKey = (typeof STAFF_ROLE_KEYS)[number];

/** URL slug and permission segment per partner type (independent_doctor maps to "doctor", TD1). */
export const PARTNER_TYPE_SLUGS = {
  shop: "shop",
  clinic: "clinic",
  independent_doctor: "doctor",
} as const;
export type PartnerTypeSlug = (typeof PARTNER_TYPE_SLUGS)[keyof typeof PARTNER_TYPE_SLUGS];

export function partnerTypeSlug(type: keyof typeof PARTNER_TYPE_SLUGS): PartnerTypeSlug {
  return PARTNER_TYPE_SLUGS[type];
}

/** The partner type for a URL slug (shop, clinic, doctor), or null for anything else (A2 §9.1). */
export function partnerTypeFromSlug(slug: string): keyof typeof PARTNER_TYPE_SLUGS | null {
  const entry = (
    Object.entries(PARTNER_TYPE_SLUGS) as [keyof typeof PARTNER_TYPE_SLUGS, string][]
  ).find(([, value]) => value === slug);
  return entry ? entry[0] : null;
}

export function partnerPermission(
  type: keyof typeof PARTNER_TYPE_SLUGS,
  action: "read" | "decide",
): StaffPermission {
  return `partner.${PARTNER_TYPE_SLUGS[type]}.${action}`;
}
