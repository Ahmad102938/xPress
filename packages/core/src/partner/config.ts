/**
 * Partner onboarding config shared by the partner site and the database mirror
 * (docs/specs/partner-t3-applications.md §6.3 to §6.6). The SQL side holds the same literals; the
 * tests on both sides pin them, so a change on one side fails until the other matches.
 */

export const PARTNER_TYPES = ["shop", "clinic", "independent_doctor"] as const;
export type PartnerType = (typeof PARTNER_TYPES)[number];

export const PARTNER_APPLICATION_STATUSES = [
  "draft",
  "submitted",
  "under_review",
  "needs_changes",
  "approved",
  "rejected",
  "suspended",
] as const;
export type PartnerApplicationStatus = (typeof PARTNER_APPLICATION_STATUSES)[number];

/** Statuses in which the applicant may edit fields. */
export const EDITABLE_STATUSES: readonly PartnerApplicationStatus[] = ["draft", "needs_changes"];

/** Form sections and the columns each one covers (§6.5). Review items point at these keys. */
export const PARTNER_SECTIONS = {
  business: ["business_name", "description", "website"],
  gstin: ["gstin"],
  pan: ["pan"],
  address: ["address_line1", "address_line2", "landmark", "city", "state_code", "pincode"],
  contact: ["contact_name", "contact_designation", "business_mobile", "business_email"],
  type_details: ["type_details", "requested_capabilities"],
} as const;
export type PartnerSectionKey = keyof typeof PARTNER_SECTIONS;
export const PARTNER_SECTION_KEYS = Object.keys(PARTNER_SECTIONS) as PartnerSectionKey[];

/**
 * Columns the applicant (and the service role) may select (§6.8). pan and gstin are write-only, so
 * `select *` fails: every read uses this list (T3-7).
 */
export const PARTNER_APPLICATION_COLUMNS = [
  "id",
  "owner_user_id",
  "partner_type",
  "status",
  "review_round",
  "business_name",
  "description",
  "website",
  "contact_name",
  "contact_designation",
  "business_mobile",
  "business_email",
  "pan_last4",
  "gstin_last4",
  "address_line1",
  "address_line2",
  "landmark",
  "city",
  "state_code",
  "pincode",
  // L2 (docs/specs/listing-l2-partner-pins.md): the partner's map pin and whether staff confirmed it.
  "location_lat",
  "location_lng",
  "location_confirmed_at",
  "requested_capabilities",
  "type_details",
  "submitted_at",
  "reviewed_at",
  "decision_reason",
  "created_at",
  "updated_at",
] as const;
/** The same list as one literal, so supabase-js can type the selected row (a test pins it). */
export const PARTNER_APPLICATION_SELECT =
  "id,owner_user_id,partner_type,status,review_round,business_name,description,website,contact_name,contact_designation,business_mobile,business_email,pan_last4,gstin_last4,address_line1,address_line2,landmark,city,state_code,pincode,location_lat,location_lng,location_confirmed_at,requested_capabilities,type_details,submitted_at,reviewed_at,decision_reason,created_at,updated_at" as const;

/** The 36 state and union territory codes accepted for state_code. */
export const INDIAN_STATE_CODES = [
  "AN",
  "AP",
  "AR",
  "AS",
  "BR",
  "CH",
  "CT",
  "DN",
  "DL",
  "GA",
  "GJ",
  "HR",
  "HP",
  "JK",
  "JH",
  "KA",
  "KL",
  "LA",
  "LD",
  "MP",
  "MH",
  "MN",
  "ML",
  "MZ",
  "NL",
  "OR",
  "PY",
  "PB",
  "RJ",
  "SK",
  "TN",
  "TG",
  "TR",
  "UP",
  "UT",
  "WB",
] as const;
export type IndianStateCode = (typeof INDIAN_STATE_CODES)[number];

/** type_details keys per partner type, with which ones submit requires (§6.6). */
export const TYPE_DETAILS_KEYS = {
  shop: {
    allowed: [
      "shop_kind",
      "owner_name",
      "drug_licence_number",
      "drug_licence_issuing_authority",
      "drug_licence_expiry",
      "pharmacist_name",
      "pharmacist_registration_number",
    ],
    required: [
      "shop_kind",
      "owner_name",
      "drug_licence_number",
      "drug_licence_issuing_authority",
      "drug_licence_expiry",
      "pharmacist_name",
      "pharmacist_registration_number",
    ],
  },
  clinic: {
    allowed: [
      "clinic_registration_number",
      "owner_admin_name",
      "applicant_is_owner",
      "specialities",
    ],
    required: ["clinic_registration_number", "owner_admin_name", "applicant_is_owner"],
  },
  independent_doctor: {
    allowed: [
      "full_name",
      "qualifications",
      "speciality",
      "medical_registration_number",
      "state_medical_council",
      "years_experience",
      "consult_mode",
      "languages",
    ],
    required: [
      "full_name",
      "qualifications",
      "speciality",
      "medical_registration_number",
      "state_medical_council",
    ],
  },
} as const satisfies Record<
  PartnerType,
  { allowed: readonly string[]; required: readonly string[] }
>;

/** Capabilities an applicant can request. Requested only; each is approved separately (D2). */
export const REQUESTABLE_CAPABILITIES = ["online_medicine_orders", "pharmacy_dispensing"] as const;

/** Error keys raised by the partner database functions (§6.11). */
export const PARTNER_ERROR = [
  "not_authenticated",
  "not_found",
  "onboarding_closed",
  "already_active",
  "rate_limited",
  "not_editable",
  "invalid_transition",
  "reason_required",
  "items_required",
  "items_not_allowed",
  "invalid_item",
  "own_application",
  "not_reviewer",
  "incomplete",
  "consent_version_mismatch",
  "reauth_required",
  "invalid_input",
  "not_supported",
  "identity_not_confirmed",
  "signup_incomplete",
  // T4 documents (docs/specs/partner-t4-documents.md §5.5)
  "invalid_doc_type",
  "invalid_file",
  "upload_missing",
  "upload_expired",
  "too_many_files",
  // P1 shop records (docs/specs/shop-partner-p1.md §8.9)
  "limit_reached",
  "too_many_pending",
  "already_pending",
  "already_decided",
  "no_change",
  "checklist_incomplete",
  "own_record",
  "stale_request",
  "file_required",
  "reference_unavailable",
  // C2a clinic team (docs/specs/clinic-c2a-record-and-team.md §6.4)
  "not_allowed",
  "already_invited",
  "already_member",
  "team_full",
  "cannot_remove_owner",
  // C4 doctor-clinic links (docs/specs/clinic-c4-doctor-links.md §8)
  "doctor_not_ready",
  "already_linked",
  "too_soon",
  // C5a doctor timings (docs/specs/clinic-c5a-doctor-timings.md §7)
  "mode_not_offered",
  "outside_clinic_hours",
  "schedule_overlap",
  "leave_overlap",
  // C7a appointments
  "too_late",
  // C10b ownership transfer (docs/specs/clinic-c10b-ownership-transfer.md §8)
  "has_own_application",
  "deletion_requested",
  "no_email",
  // BP0a B5: a rare lock race; the action was rolled back and can be tried again
  "busy",
  // C11 clinic photos (docs/specs/clinic-c11-tags-and-photos.md §6.4)
  "confirm_required",
  "too_many_photos",
  "file_unavailable",
] as const;
export type PartnerErrorKey = (typeof PARTNER_ERROR)[number];

/** Maps a database error message to a partner error key, or "invalid_field" with its column. */
export function parsePartnerError(
  message: string | null | undefined,
): { key: PartnerErrorKey } | { key: "invalid_field"; field: string } | { key: "unknown" } {
  if (!message) return { key: "unknown" };
  const field = /^invalid_field:([a-z_0-9]+)$/.exec(message);
  if (field?.[1]) return { key: "invalid_field", field: field[1] };
  return (PARTNER_ERROR as readonly string[]).includes(message)
    ? { key: message as PartnerErrorKey }
    : { key: "unknown" };
}
