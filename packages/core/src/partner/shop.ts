import { z } from "zod";

/**
 * P1 shop records (docs/specs/shop-partner-p1.md §8.2-§8.3): zod schemas for the owner read payloads
 * (jsonb from my_shop_*) and the owner action inputs. They live here because the partner app has no zod
 * dependency of its own; the database stays authoritative and checks every value again.
 */
export const SHOP_CHANGE_KINDS = [
  "display_name",
  "primary_phone",
  "logo",
  "address",
  "drug_licence",
  "shop_registration",
] as const;
export type ShopChangeKindKey = (typeof SHOP_CHANGE_KINDS)[number];
export const SHOP_FILE_PURPOSES = ["logo", "licence", "address_proof"] as const;
export type ShopFilePurpose = (typeof SHOP_FILE_PURPOSES)[number];

const text = z.string().nullable();
const interval = z.tuple([z.string(), z.string()]);
const effectiveState = z.enum([
  "draft",
  "in_review",
  "changes_requested",
  "approved",
  "paused",
  "suspended",
]);
const changeKind = z.enum(SHOP_CHANGE_KINDS);
const licence = z.object({
  kind: z.enum(["drug_licence", "shop_registration"]),
  number: text,
  issuing_authority: text,
  issued_on: text,
  expires_on: text,
  status: z.enum(["valid", "due_soon", "expired"]),
  last_verified_on: text,
  has_file: z.boolean(),
  file_state: text,
  // P3 (docs/specs/partner-p3-document-verification.md §3.5): HCQ asked for a renewed licence.
  // Optional, so the app works before and after the P3 migrations.
  needs_update: z.boolean().optional(),
  rejection_reason: text.optional(),
});
const notification = z.object({
  id: z.string().nullable(),
  kind: z.string(),
  params: z.record(z.string(), z.unknown()),
  read_at: text,
  created_at: z.string(),
});
const checklistStep = z.object({ key: z.string(), done: z.boolean(), required: z.boolean() });

export const shopWorkspaceRowSchema = z.object({
  workspace_id: z.string(),
  partner_type: z.string(),
  application_id: z.string(),
  display_name: z.string(),
  reference: z.string(),
  effective_state: effectiveState,
});
export type ShopWorkspaceRow = z.infer<typeof shopWorkspaceRowSchema>;

export const shopShellSchema = z.object({
  effective_state: effectiveState,
  display_name: z.string(),
  reference: z.string(),
  unread: z.number(),
});
export const shopDashboardSchema = z.object({
  effective_state: effectiveState,
  state_reason: text,
  verified_on: text,
  submitted_at: text,
  checklist: z.array(checklistStep),
  can_submit: z.boolean(),
  today: z.object({
    is_open: z.boolean(),
    source: z.string(),
    intervals: z.array(interval).nullable(),
    closure: z.object({ starts_on: z.string(), ends_on: text }).nullable(),
  }),
  licences: z.array(licence),
  notifications: z.array(notification),
  escalated: z.boolean().optional(), // P2
  // L1 (docs/specs/listing-l1-public-directory.md §7): in the patient directory, and on the map.
  listing: z.object({ listed: z.boolean(), on_map: z.boolean() }).nullable().optional(),
});
export const shopProfileSchema = z.object({
  effective_state: effectiveState,
  state_reason: text,
  verified_on: text,
  reference: z.string(),
  display_name: z.string(),
  description: text,
  primary_phone: z.string(),
  alternate_phone: text,
  business_email: text,
  logo: z.object({ file_id: z.string(), state: z.string() }).nullable(),
  address: z.object({
    address_line1: z.string(),
    address_line2: text,
    landmark: text,
    city: z.string(),
    state_code: z.string(),
    pincode: z.string(),
  }),
  licences: z.array(licence),
  changes: z.array(
    z.object({
      kind: changeKind,
      open: z
        .object({
          id: z.string(),
          proposed: z.record(z.string(), z.unknown()),
          created_at: z.string(),
          file: z.object({ file_id: z.string() }).nullable(),
          escalated: z.boolean().optional(), // P2
        })
        .nullable(),
      last_decided: z
        .object({
          status: z.enum(["approved", "rejected", "withdrawn"]),
          decision_reason: text,
          decided_at: text,
        })
        .nullable(),
    }),
  ),
  gstin_last4: text,
  agreement: z.object({ version: z.string(), signed_on: z.string() }).nullable(),
  limits: z.object({ max_pending_changes: z.number() }),
  escalated: z.boolean().optional(), // P2
});
export const shopHoursSchema = z.object({
  effective_state: effectiveState,
  week: z.record(z.string(), z.array(interval)).nullable(),
  special_days: z.array(
    z.object({
      id: z.string(),
      on_date: z.string(),
      label: z.string(),
      closed: z.boolean(),
      intervals: z.array(interval),
    }),
  ),
  closure: z
    .object({ id: z.string(), starts_on: z.string(), ends_on: text, note: text })
    .nullable(),
  open_now: z.object({ is_open: z.boolean(), source: z.string() }),
  limits: z.object({
    max_intervals_per_day: z.number(),
    max_special_days: z.number(),
    horizon_days: z.number(),
  }),
});
export const shopNotificationRowsSchema = z.array(notification);

export type ShopDashboardRaw = z.infer<typeof shopDashboardSchema>;
export type ShopProfileRaw = z.infer<typeof shopProfileSchema>;
export type ShopHoursRaw = z.infer<typeof shopHoursSchema>;
export type ShopNotificationRaw = z.infer<typeof notification>;
export type ShopLicenceRaw = z.infer<typeof licence>;

/** Parses a payload or returns null (callers fail closed). */
export function parseShopPayload<T>(schema: z.ZodType<T>, raw: unknown): T | null {
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------------------------------------
// Owner action inputs (shapes only; value rules are the database's, §6.3-§6.5)
// ---------------------------------------------------------------------------------------------
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const time = z.string().regex(/^\d{2}:\d{2}$/);
const shortText = (max: number) => z.string().max(max);

export const shopDetailsInput = z.strictObject({
  shopId: uuid,
  description: shortText(500),
  alternatePhone: shortText(20),
  email: shortText(254),
});
export const shopHoursInput = z.strictObject({
  shopId: uuid,
  week: z
    .record(z.enum(["1", "2", "3", "4", "5", "6", "7"]), z.array(z.tuple([time, time])).max(10))
    .nullable(),
  closure: z
    .union([
      z.strictObject({ on: z.literal(false) }),
      z.strictObject({
        on: z.literal(true),
        starts_on: isoDate,
        ends_on: isoDate.nullable(),
        note: shortText(200).nullable(),
      }),
    ])
    .nullable(),
});
export const shopSpecialDayInput = z.strictObject({
  shopId: uuid,
  id: uuid.nullable(),
  date: isoDate,
  label: shortText(60),
  closed: z.boolean(),
  intervals: z.array(z.tuple([time, time])).max(10),
});
export const shopRemoveSpecialDayInput = z.strictObject({ shopId: uuid, id: uuid });
export const shopClosureInput = z.strictObject({
  shopId: uuid,
  on: z.boolean(),
  date: isoDate,
});
export const shopChangeInput = z.strictObject({
  shopId: uuid,
  kind: z.enum(SHOP_CHANGE_KINDS),
  proposed: z.record(z.string(), z.union([z.string().max(200), z.null()])),
  reason: shortText(500),
  fileId: uuid.nullable(),
});
export const shopIdInput = z.strictObject({ shopId: uuid });
export const shopChangeIdInput = z.strictObject({ requestId: uuid });
export const shopFileStartInput = z.strictObject({
  shopId: uuid,
  purpose: z.enum(SHOP_FILE_PURPOSES),
  mime: z.enum(["application/pdf", "image/jpeg", "image/png"]),
  size: z.number().int().min(1).max(5_242_880),
});
export const shopFileIdInput = z.strictObject({ fileId: uuid });
export const shopFileFinalizeInput = z.strictObject({
  fileId: uuid,
  mime: z.enum(["application/pdf", "image/jpeg", "image/png"]),
});
export const shopNotificationsReadInput = z.strictObject({
  shopId: uuid,
  ids: z.array(uuid).max(100).nullable(),
});
