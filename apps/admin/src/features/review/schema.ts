import { z } from "zod";

/**
 * The admin_partner_application jsonb (docs/specs/admin-a2-review-queues.md §8.5). Strict objects:
 * a payload with any extra key (for example pan, gstin or owner_user_id) fails to parse, and the page
 * shows the generic error instead of rendering it.
 */
const status = z.enum([
  "draft",
  "submitted",
  "under_review",
  "needs_changes",
  "approved",
  "rejected",
  "suspended",
]);
const text = z.string().nullable();

export const applicationDetailSchema = z.strictObject({
  application: z.strictObject({
    id: z.string(),
    partner_type: z.enum(["shop", "clinic", "independent_doctor"]),
    status,
    review_round: z.number().int(),
    business_name: text,
    description: text,
    website: text,
    contact_name: text,
    contact_designation: text,
    business_mobile: text,
    business_email: text,
    pan_last4: text,
    gstin_last4: text,
    address_line1: text,
    address_line2: text,
    landmark: text,
    city: text,
    state_code: text,
    pincode: text,
    requested_capabilities: z.array(z.string()).nullable(),
    type_details: z.record(z.string(), z.unknown()).nullable(),
    submitted_at: text,
    reviewed_at: text,
    decision_reason: text,
    created_at: z.string(),
    updated_at: z.string(),
  }),
  picked_up_by_name: text,
  is_self: z.boolean(),
  can_decide: z.boolean(),
  // L2 (docs/specs/listing-l2-partner-pins.md §8): the partner's map pin; optional for the release order.
  location: z
    .strictObject({
      lat: z.number(),
      lng: z.number(),
      confirmed_at: text,
      confirmed_by_name: text,
    })
    .nullable()
    .optional(),
  allowed_decisions: z.array(status),
  documents: z.array(
    z.strictObject({
      id: z.string(),
      doc_type: z.string(),
      declared_mime: z.string(),
      size_bytes: z.number().nullable(),
      review_state: z.enum(["pending_check", "uploaded", "needs_replacement"]),
      uploaded_at: text,
    }),
  ),
  missing_documents: z.array(z.string()),
  decisions: z.array(
    z.strictObject({
      review_round: z.number().int(),
      from_status: status.nullable(),
      to_status: status,
      reason: text,
      withdrawn: z.boolean(),
      created_at: z.string(),
      actor_kind: z.enum(["staff", "applicant", "unknown"]),
      actor_name: text,
    }),
  ),
  review_items: z.array(
    z.strictObject({
      review_round: z.number().int(),
      target_type: z.enum(["section", "document"]),
      target_key: z.string(),
      partner_note: z.string(),
      doc_type: text,
    }),
  ),
  notes: z.array(
    z.strictObject({
      id: z.string(),
      body: z.string(),
      author_name: text,
      created_at: z.string(),
      decision_id: text,
    }),
  ),
  notes_total: z.number().int(),
});

export type ApplicationDetail = z.infer<typeof applicationDetailSchema>;
export type ReviewDocument = ApplicationDetail["documents"][number];
export type ReviewStatus = z.infer<typeof status>;

export function parseApplicationDetail(raw: unknown): ApplicationDetail | null {
  const parsed = applicationDetailSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** admin_partner_applicant (spec §8.5a): the account behind the application. Strict: no user id. */
const statusEnum = z.enum([
  "draft",
  "submitted",
  "under_review",
  "needs_changes",
  "approved",
  "rejected",
  "suspended",
]);
export const applicantSchema = z.strictObject({
  account: z.strictObject({
    full_name: z.string().nullable(),
    email: z.string().nullable(),
    email_verified: z.boolean(),
    phone: z.string().nullable(),
    phone_verified: z.boolean(),
    preferred_language: z.string().nullable(),
    sign_in_methods: z.array(z.string()),
    account_created_at: z.string().nullable(),
    last_sign_in_at: z.string().nullable(),
  }),
  consents: z.array(
    z.strictObject({
      consent_type: z.string(),
      document_version: z.string(),
      granted: z.boolean(),
      source: z.string(),
      recorded_at: z.string(),
    }),
  ),
  journey: z.array(
    z.strictObject({
      action: z.string(),
      created_at: z.string(),
      metadata: z.record(z.string(), z.unknown()),
    }),
  ),
  other_applications: z.array(
    z.strictObject({
      id: z.string(),
      partner_type: z.enum(["shop", "clinic", "independent_doctor"]),
      status: statusEnum,
      submitted_at: z.string().nullable(),
      reviewed_at: z.string().nullable(),
    }),
  ),
});
export type ApplicantAccount = z.infer<typeof applicantSchema>;

export function parseApplicant(raw: unknown): ApplicantAccount | null {
  const parsed = applicantSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
