import { z } from "zod";

/**
 * Shapes of the L1 staff listing functions (docs/specs/listing-l1-public-directory.md §4.5). Unknown
 * keys are tolerated (additive releases); missing required keys fail closed.
 */
export const LISTING_VIEWS = ["pins", "hidden", "all"] as const;
export type ListingView = (typeof LISTING_VIEWS)[number];
export const LISTING_TYPES = ["shop", "clinic", "independent_doctor"] as const;

const actor = z.object({ kind: z.enum(["staff", "owner", "system"]), name: z.string().nullable() });

export const listingRow = z.object({
  application_id: z.string(),
  reference: z.string(),
  type: z.enum(LISTING_TYPES),
  name: z.string().nullable(),
  city: z.string().nullable(),
  pin_state: z.enum(["none", "suggested", "confirmed"]),
  pin_current: z.boolean(),
  hidden: z.boolean(),
  listed: z.boolean(),
  created_at: z.string(),
});
export type ListingRow = z.infer<typeof listingRow>;

const listingPage = z.object({
  rows: z.array(listingRow),
  next: z.object({ at: z.string(), id: z.string() }).nullable(),
});
export type ListingPage = z.infer<typeof listingPage>;

export const LISTING_REASONS = [
  "not_approved",
  "no_consent",
  "deletion_requested",
  "hidden",
  "shop_state",
  "licence_expired",
  "licence_rejected",
  "registration_unverified",
] as const;

const listingDetail = listingRow.extend({
  partner_id: z.string().nullable(),
  address: z.string().nullable(),
  address_key: z.string().nullable(),
  pin: z
    .object({
      lat: z.number(),
      lng: z.number(),
      state: z.enum(["suggested", "confirmed"]),
      set_at: z.string(),
      set_by: actor,
    })
    .nullable(),
  hidden_info: z.object({ at: z.string(), reason: z.string(), by: actor }).nullable(),
  reasons: z.array(z.string()),
  can_decide: z.boolean(),
  is_self: z.boolean(),
});
export type ListingDetail = z.infer<typeof listingDetail>;

export function parseListingPage(value: unknown): ListingPage | null {
  const parsed = listingPage.safeParse(value);
  return parsed.success ? parsed.data : null;
}
export function parseListingDetail(value: unknown): ListingDetail | null {
  const parsed = listingDetail.safeParse(value);
  return parsed.success ? parsed.data : null;
}
