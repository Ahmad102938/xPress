import { z } from "zod";

/**
 * Shapes of the P1 staff shop functions (docs/specs/shop-partner-p1.md §8.6). Strict objects: a payload
 * with an unexpected key (for example owner_user_id, pan or gstin) fails to parse and the page shows the
 * generic error instead of rendering it.
 */
const text = z.string().nullable();

export const PROFILE_STATES = [
  "draft",
  "in_review",
  "changes_requested",
  "approved",
  "paused",
] as const;
export const EFFECTIVE_STATES = [...PROFILE_STATES, "suspended"] as const;
export const CHANGE_KINDS = [
  "display_name",
  "primary_phone",
  "logo",
  "address",
  "drug_licence",
  "shop_registration",
] as const;
export const SHOP_VIEWS = [
  "in_review",
  "changes_requested",
  "paused",
  "approved",
  "draft",
  "suspended",
  "licence_expired",
  "licence_due_soon",
  "all",
  "escalated",
  "licence_needs_update",
] as const;

const profileState = z.enum(PROFILE_STATES);
const effectiveState = z.enum(EFFECTIVE_STATES);
const changeKind = z.enum(CHANGE_KINDS);
const changeStatus = z.enum(["pending", "approved", "rejected", "withdrawn"]);
const licenceStatus = z.enum(["valid", "due_soon", "expired"]);
const actor = z.strictObject({ kind: z.enum(["staff", "owner", "system"]), name: text });
const interval = z.tuple([z.string(), z.string()]);

export type ProfileState = z.infer<typeof profileState>;
export type EffectiveState = z.infer<typeof effectiveState>;
export type ChangeKind = z.infer<typeof changeKind>;
export type ChangeStatus = z.infer<typeof changeStatus>;
export type LicenceStatus = z.infer<typeof licenceStatus>;
export type ShopView = (typeof SHOP_VIEWS)[number];
export type Actor = z.infer<typeof actor>;

// ---------------------------------------------------------------------------------------------
// admin_shop_list, admin_change_requests, admin_shop_history: { rows, next }
// ---------------------------------------------------------------------------------------------
export const shopListRow = z.strictObject({
  id: z.string(),
  reference: z.string(),
  display_name: z.string(),
  city: z.string(),
  state_code: z.string(),
  effective_state: effectiveState,
  licence_status: licenceStatus,
  open_changes: z.number().int(),
  state_changed_at: z.string(),
  verified_on: text,
  // P2: optional, so the app works before and after the P2 migrations (§8).
  escalated: z.boolean().optional(),
  // P3 (docs/specs/partner-p3-document-verification.md §3.5), optional for the same reason
  licence_needs_update: z.boolean().optional(),
});
export type ShopListRow = z.infer<typeof shopListRow>;
const shopCursor = z.union([
  z.strictObject({ at: z.string(), id: z.string() }),
  z.strictObject({ on: z.string(), id: z.string() }),
]);
export type ShopCursor = z.infer<typeof shopCursor>;
const shopListPage = z.strictObject({ rows: z.array(shopListRow), next: shopCursor.nullable() });
export type ShopListPage = z.infer<typeof shopListPage>;

export const changeListRow = z.strictObject({
  id: z.string(),
  partner_id: z.string(),
  reference: z.string(),
  display_name: z.string(),
  kind: changeKind,
  status: changeStatus,
  created_at: z.string(),
  closed_at: text,
  escalated: z.boolean().optional(),
});
export type ChangeListRow = z.infer<typeof changeListRow>;
const timeCursor = z.strictObject({ at: z.string(), id: z.string() });
export type TimeCursor = z.infer<typeof timeCursor>;
const changeListPage = z.strictObject({
  rows: z.array(changeListRow),
  next: timeCursor.nullable(),
});
export type ChangeListPage = z.infer<typeof changeListPage>;

export const historyRow = z.strictObject({
  id: z.string(),
  action: z.string(),
  created_at: z.string(),
  actor,
  metadata: z.record(z.string(), z.unknown()),
  reason: text,
});
export type HistoryRow = z.infer<typeof historyRow>;
const historyPage = z.strictObject({ rows: z.array(historyRow), next: timeCursor.nullable() });
export type HistoryPage = z.infer<typeof historyPage>;

// ---------------------------------------------------------------------------------------------
// admin_shop_get
// ---------------------------------------------------------------------------------------------
const licence = z.strictObject({
  kind: z.enum(["drug_licence", "shop_registration"]),
  number: text,
  issuing_authority: text,
  issued_on: text,
  expires_on: text,
  status: licenceStatus,
  last_verified_on: text,
  has_file: z.boolean(),
  file_state: text,
  // P3 (optional for the release order): partner keys, then staff keys from admin_shop_get
  needs_update: z.boolean().optional(),
  rejection_reason: text.optional(),
  document_id: text.optional(),
  application_id: text.optional(),
  file_id: text.optional(),
  rejected_at: text.optional(),
  last_verified_at: text.optional(),
});
export type ShopLicence = z.infer<typeof licence>;

const ownerChange = z.strictObject({
  kind: changeKind,
  open: z
    .strictObject({
      id: z.string(),
      proposed: z.record(z.string(), z.unknown()),
      created_at: z.string(),
      file: z.strictObject({ file_id: z.string() }).nullable(),
      escalated: z.boolean().optional(),
    })
    .nullable(),
  last_decided: z
    .strictObject({ status: changeStatus, decision_reason: text, decided_at: text })
    .nullable(),
});

export const changeRequest = z.strictObject({
  id: z.string(),
  kind: changeKind,
  status: changeStatus,
  proposed: z.record(z.string(), z.unknown()),
  previous: z.record(z.string(), z.unknown()).nullable(),
  current: z.record(z.string(), z.unknown()).nullable(),
  file_id: text,
  owner_reason: z.string(),
  decision_reason: text,
  created_at: z.string(),
  decided_at: text,
  withdrawn_at: text,
  decided_by: actor.nullable(),
  // P2 (staff only)
  escalated_at: text.optional(),
  escalated_by: actor.nullable().optional(),
  escalation_reason: text.optional(),
});
export type ChangeRequest = z.infer<typeof changeRequest>;

export const shopFile = z.strictObject({
  id: z.string(),
  purpose: z.enum(["logo", "licence", "address_proof"]),
  state: z.enum(["pending_check", "uploaded", "needs_replacement"]),
  declared_mime: z.string(),
  size_bytes: z.number().nullable(),
  uploaded_at: text,
  carried_over: z.boolean(),
});
export type ShopFile = z.infer<typeof shopFile>;

export const shopDetailSchema = z.strictObject({
  id: z.string(),
  effective_state: effectiveState,
  state_reason: text,
  verified_on: text,
  reference: z.string(),
  display_name: z.string(),
  description: text,
  primary_phone: z.string(),
  alternate_phone: text,
  business_email: text,
  logo: z.strictObject({ file_id: z.string(), state: z.string() }).nullable(),
  address: z.strictObject({
    address_line1: z.string(),
    address_line2: text,
    landmark: text,
    city: z.string(),
    state_code: z.string(),
    pincode: z.string(),
  }),
  licences: z.array(licence),
  changes: z.array(ownerChange),
  gstin_last4: text,
  agreement: z.strictObject({ version: z.string(), signed_on: z.string() }).nullable(),
  limits: z.strictObject({ max_pending_changes: z.number().int() }),
  week: z.record(z.enum(["1", "2", "3", "4", "5", "6", "7"]), z.array(interval)).nullable(),
  special_days: z.array(
    z.strictObject({
      id: z.string(),
      on_date: z.string(),
      label: z.string(),
      closed: z.boolean(),
      intervals: z.array(interval),
    }),
  ),
  closure: z
    .strictObject({ id: z.string(), starts_on: z.string(), ends_on: text, note: text })
    .nullable(),
  open_now: z.strictObject({ is_open: z.boolean(), source: z.string() }),
  checklist: z.array(z.strictObject({ key: z.string(), done: z.boolean(), required: z.boolean() })),
  application: z.strictObject({ id: z.string(), status: z.string() }),
  files: z.array(shopFile),
  change_requests: z.array(changeRequest),
  events: z.array(
    z.strictObject({
      kind: z.enum(["state_changed", "reverified", "escalated", "sent_back", "licence_rejected"]),
      from_state: profileState.nullable(),
      to_state: profileState.nullable(),
      reason: text,
      created_at: z.string(),
      actor,
    }),
  ),
  owner_deletion_requested: z.boolean(),
  can_decide: z.boolean(),
  is_self: z.boolean(),
  // P2 (staff only; optional for the release order, §8)
  escalated: z.boolean().optional(),
  escalated_at: text.optional(),
  escalated_by: actor.nullable().optional(),
  escalation_reason: text.optional(),
  can_decide_escalated: z.boolean().optional(),
});
export type ShopDetail = z.infer<typeof shopDetailSchema>;

function parse<T>(schema: z.ZodType<T>, raw: unknown): T | null {
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export const parseShopDetail = (raw: unknown) => parse(shopDetailSchema, raw);
export const parseShopListPage = (raw: unknown) => parse(shopListPage, raw);
export const parseChangeListPage = (raw: unknown) => parse(changeListPage, raw);
export const parseHistoryPage = (raw: unknown) => parse(historyPage, raw);

/** A list cursor from the client: only the two shapes the database accepts. */
export function parseCursor(raw: unknown): ShopCursor | null {
  return parse(shopCursor, raw);
}
export function parseTimeCursor(raw: unknown): TimeCursor | null {
  return parse(timeCursor, raw);
}
