import { z } from "zod";
import { INDIAN_STATE_CODES } from "./config";

/**
 * C2a clinic team and profile (docs/specs/clinic-c2a-record-and-team.md §6.1, §6.4). Shapes only; access,
 * roles, caps and value rules are the database's. C11 custom tags: only count and length here, for instant
 * feedback; the content rules (claims, phone numbers, links) live in the database (clinic_tags_clean).
 */
export const CLINIC_FACILITIES = [
  "parking",
  "pharmacy",
  "laboratory",
  "xray",
  "ultrasound",
  "ecg",
  "wheelchair_access",
  "waiting_area",
  "drinking_water",
  "toilet",
  "card_payment",
  "upi_payment",
] as const;

export const CLINIC_ACCESSIBILITY = [
  "step_free_entry",
  "ramp",
  "lift",
  "accessible_toilet",
  "ground_floor",
  "sign_language",
  "hindi_speaking_staff",
] as const;

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const clinicInviteInput = z.strictObject({
  workspaceId: uuid,
  email: z.string().trim().toLowerCase().max(254).regex(EMAIL),
  // C7b-1: a clinic admin or a Clinic Staff (front desk) member.
  role: z.enum(["clinic_admin", "clinic_staff"]).default("clinic_admin"),
});
export const clinicMemberInput = z.strictObject({ workspaceId: uuid, memberId: uuid });
export const clinicWorkspaceInput = z.strictObject({ workspaceId: uuid });
/** C10b: the proposed clinic admin accepts (with the consent versions shown) or declines an ownership transfer. */
export const ownerTransferResponseInput = z.strictObject({
  workspaceId: uuid,
  transferId: uuid,
  accept: z.boolean(),
  agreementVersion: z.string().max(40).nullable(),
  listingVersion: z.string().max(40).nullable(),
});
/** C10a: the clinic pauses or resumes itself. */
export const clinicPauseInput = z.strictObject({ workspaceId: uuid, paused: z.boolean() });
/** OF1: the owner accepts or stops HCQ-funded offers. */
export const clinicOffersInput = z.strictObject({ workspaceId: uuid, on: z.boolean() });
export const clinicInviteResponseInput = z.strictObject({
  invitationId: uuid,
  accept: z.boolean(),
});

const optionalText = z
  .string()
  .trim()
  .max(1000)
  .transform((v) => (v === "" ? null : v));

/** C11 (docs/specs/clinic-c11-tags-and-photos.md §5): the clinic's own tags, per group. */
export const CLINIC_CUSTOM_TAG_MAX = 10;
export const CLINIC_CUSTOM_TAG_MIN_CHARS = 2;
export const CLINIC_CUSTOM_TAG_MAX_CHARS = 30;
export const clinicCustomTag = z
  .string()
  .transform((v) => v.normalize("NFKC").replace(/\s+/g, " ").trim())
  .pipe(z.string().min(CLINIC_CUSTOM_TAG_MIN_CHARS).max(CLINIC_CUSTOM_TAG_MAX_CHARS));

export const clinicProfileInput = z.strictObject({
  workspaceId: uuid,
  description: optionalText,
  appointmentInstructions: optionalText,
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .refine((v) => v === "" || EMAIL.test(v))
    .transform((v) => (v === "" ? null : v)),
  facilities: z.array(z.enum(CLINIC_FACILITIES)).max(CLINIC_FACILITIES.length),
  accessibility: z.array(z.enum(CLINIC_ACCESSIBILITY)).max(CLINIC_ACCESSIBILITY.length),
  /** C11: absent keeps the stored tags (older forms). */
  customFacilities: z.array(clinicCustomTag).max(CLINIC_CUSTOM_TAG_MAX).optional(),
  customAccessibility: z.array(clinicCustomTag).max(CLINIC_CUSTOM_TAG_MAX).optional(),
});
export type ClinicProfileInput = z.input<typeof clinicProfileInput>;

/** C2b-2: a request to change a reviewed clinic field (values are checked again by the database). */
export const CLINIC_CHANGE_KINDS = ["name", "phone", "licence", "address", "logo"] as const;
export type ClinicChangeKind = (typeof CLINIC_CHANGE_KINDS)[number];
export const clinicChangeInput = z.discriminatedUnion("kind", [
  z.strictObject({
    workspaceId: uuid,
    kind: z.literal("name"),
    name: z.string().trim().min(2).max(120),
  }),
  z.strictObject({
    workspaceId: uuid,
    kind: z.literal("phone"),
    phone: z
      .string()
      .transform((v) => v.replace(/[\s-]/g, ""))
      .transform((v) => (/^[6-9]\d{9}$/.test(v) ? `+91${v}` : v))
      .pipe(z.string().regex(/^\+91[6-9]\d{9}$/)),
  }),
  z.strictObject({
    workspaceId: uuid,
    kind: z.literal("licence"),
    number: z.string().trim().min(2).max(60),
    authority: z.string().trim().min(2).max(120),
    expiresOn: z
      .string()
      .trim()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/),
  }),
  // C2b-3a: a new address with its map pin.
  z.strictObject({
    workspaceId: uuid,
    kind: z.literal("address"),
    line1: z.string().trim().min(3).max(120),
    line2: z.string().trim().max(120),
    landmark: z.string().trim().max(120),
    city: z.string().trim().min(2).max(60),
    stateCode: z.enum(INDIAN_STATE_CODES),
    pincode: z.string().regex(/^[1-9]\d{5}$/),
    lat: z.number().min(6).max(37.6),
    lng: z.number().min(68).max(97.5),
  }),
  // C2b-3c: an uploaded logo file.
  z.strictObject({ workspaceId: uuid, kind: z.literal("logo"), fileId: uuid }),
]);
export const clinicChangeWithdrawInput = z.strictObject({ workspaceId: uuid, id: uuid });

/** C2b-3c: start a clinic logo upload (JPEG or PNG, up to 2 MB); finalize or discard it. */
export const CLINIC_LOGO_MAX_BYTES = 2_097_152;
export const clinicLogoStartInput = z.strictObject({
  workspaceId: uuid,
  mime: z.enum(["image/jpeg", "image/png"]),
  size: z.number().int().min(1).max(CLINIC_LOGO_MAX_BYTES),
});
export const clinicLogoFileInput = z.strictObject({
  workspaceId: uuid,
  fileId: uuid,
  mime: z.enum(["image/jpeg", "image/png"]),
});

/** DP1 (docs/specs/doctor-dp1-profile-details.md): limits the database enforces too. */
export const DOCTOR_CONDITIONS_MAX = 12;
export const DOCTOR_ENTRIES_MAX = 10;
export const DOCTOR_YEAR_MIN = 1940;
/** DP1: the doctor's photo, JPEG after the browser re-encode. */
export const DOCTOR_PHOTO_MAX_BYTES = 2_097_152;
const entryYear = z.number().int().min(DOCTOR_YEAR_MIN).max(2100);

/** C3a: the independent doctor's own profile fields (no HCQ review; credentials stay on the application). */
export const doctorProfileInput = z.strictObject({
  workspaceId: uuid,
  biography: z
    .string()
    .trim()
    .max(1500)
    .refine((v) => !/(verified|a-curexpress)/i.test(v))
    .transform((v) => (v === "" ? null : v)),
  languages: z
    .array(z.string().trim().min(2).max(40))
    .max(10)
    .transform((v) => (v.length === 0 ? null : [...new Set(v)])),
  yearsExperience: z.number().int().min(0).max(70).nullable(),
  /** DP1: condition slugs from the managed list (the database checks them) and work history. */
  conditions: z.array(z.string().regex(/^[a-z0-9-]{2,60}$/)).max(DOCTOR_CONDITIONS_MAX),
  experience: z
    .array(
      z.strictObject({
        role: z.string().trim().min(2).max(80),
        place: z.string().trim().min(2).max(120),
        startYear: entryYear,
        endYear: entryYear.nullable(),
      }),
    )
    .max(DOCTOR_ENTRIES_MAX),
});

/** C3b-2: a doctor's proof (PDF/JPEG/PNG) or signed agreement (PDF) upload, up to 5 MB. */
export const DOCTOR_FILE_MAX_BYTES = 5_242_880;
const doctorFileMime = z.enum(["application/pdf", "image/jpeg", "image/png"]);
export const doctorFileStartInput = z
  .strictObject({
    workspaceId: uuid,
    purpose: z.enum(["credential_proof", "agreement", "doctor_photo"]),
    mime: doctorFileMime,
    size: z.number().int().min(1).max(DOCTOR_FILE_MAX_BYTES),
  })
  .refine((v) => v.purpose !== "agreement" || v.mime === "application/pdf")
  .refine(
    (v) =>
      v.purpose !== "doctor_photo" || (v.mime === "image/jpeg" && v.size <= DOCTOR_PHOTO_MAX_BYTES),
  );
export const doctorFileInput = z.strictObject({
  workspaceId: uuid,
  fileId: uuid,
  mime: doctorFileMime,
  /** DP1: a photo gets the full JPEG header check. */
  photo: z.boolean().optional(),
});
export const doctorAgreementInput = z.strictObject({ workspaceId: uuid, fileId: uuid });

/** C3b-2: a reviewed change; lengths follow the application validator. */
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
export const doctorChangeInput = z.discriminatedUnion("kind", [
  z.strictObject({
    workspaceId: uuid,
    kind: z.literal("name"),
    fileId: uuid,
    fullName: text(2, 80),
  }),
  z.strictObject({
    workspaceId: uuid,
    kind: z.literal("registration"),
    fileId: uuid,
    registrationNumber: text(3, 60),
    stateCouncil: text(2, 120),
    registrationYear: z
      .string()
      .trim()
      .regex(/^\d{4}$/)
      .optional(),
  }),
  z.strictObject({
    workspaceId: uuid,
    kind: z.literal("education"),
    fileId: uuid,
    entries: z
      .array(
        z.strictObject({
          degree: text(2, 120),
          institution: text(2, 120),
          startYear: entryYear.nullable(),
          endYear: entryYear,
        }),
      )
      .min(1)
      .max(DOCTOR_ENTRIES_MAX),
  }),
  z.strictObject({
    workspaceId: uuid,
    kind: z.literal("photo"),
    fileId: uuid,
    /** The doctor confirmed that only they are in the picture. */
    confirmed: z.literal(true),
  }),
  z.strictObject({
    workspaceId: uuid,
    kind: z.literal("qualifications"),
    fileId: uuid,
    qualifications: text(2, 200),
    speciality: text(2, 60),
  }),
  z.strictObject({
    workspaceId: uuid,
    kind: z.literal("consult_mode"),
    consultMode: z.enum(["online", "at_clinic", "both"]),
  }),
]);
export type DoctorChangeInput = z.infer<typeof doctorChangeInput>;
export const doctorPhotoRemoveInput = z.strictObject({ workspaceId: uuid });
export const doctorChangeWithdrawInput = z.strictObject({ workspaceId: uuid, id: uuid });

/** C4: doctor-clinic links (docs/specs/clinic-c4-doctor-links.md §8). */
export const clinicLinkRequestInput = z.strictObject({
  workspaceId: uuid,
  doctorReference: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.string().regex(/^DOC-[A-Z0-9]{4,12}$/)),
  registrationNumber: z
    .string()
    .transform((v) => v.replace(/\s/g, ""))
    .pipe(z.string().min(3).max(60)),
});
export const doctorLinkRequestInput = z.strictObject({
  workspaceId: uuid,
  clinicReference: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.string().regex(/^CLN-[A-Z0-9]{4,12}$/)),
});
export const linkRespondInput = z.strictObject({
  workspaceId: uuid,
  id: uuid,
  accept: z.boolean(),
});
export const linkIdInput = z.strictObject({ workspaceId: uuid, id: uuid });
export const linkEndInput = z.strictObject({
  workspaceId: uuid,
  id: uuid,
  reason: z.string().trim().max(500),
});

/** C5a: doctor timings (docs/specs/clinic-c5a-doctor-timings.md §7). The database checks the week itself. */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const weekInput = z.record(
  z.enum(["1", "2", "3", "4", "5", "6", "7"]),
  z.array(z.tuple([z.string().regex(/^\d{2}:\d{2}$/), z.string().regex(/^\d{2}:\d{2}$/)])).max(4),
);
const slotMinutes = z.number().int().min(10).max(60).multipleOf(5);
export const onlineScheduleInput = z.strictObject({
  workspaceId: uuid,
  week: weekInput,
  slotMinutes,
  effectiveFrom: isoDate,
});
export const proposeScheduleInput = z.strictObject({
  workspaceId: uuid,
  linkId: uuid,
  week: weekInput,
  slotMinutes,
  effectiveFrom: isoDate,
});
export const respondScheduleInput = z.strictObject({
  workspaceId: uuid,
  versionId: uuid,
  accept: z.boolean(),
  reason: z.string().trim().max(500),
});
export const scheduleVersionInput = z.strictObject({ workspaceId: uuid, versionId: uuid });
export const leaveInput = z.strictObject({ workspaceId: uuid, startsOn: isoDate, endsOn: isoDate });
export const leaveRemoveInput = z.strictObject({ workspaceId: uuid, id: uuid });

/** C5b: fees, the clinic's visit switch, slot previews (docs/specs/clinic-c5b-fees-modes-slots.md §6). */
export const doctorFeeInput = z.strictObject({
  workspaceId: uuid,
  linkId: uuid.nullable(),
  amountRupees: z.number().int().min(1).max(1_000_000),
});
export const clinicVisitsInput = z.strictObject({
  workspaceId: uuid,
  linkId: uuid,
  off: z.boolean(),
});
export const slotPreviewInput = z.strictObject({
  workspaceId: uuid,
  linkId: uuid.nullable(),
  side: z.enum(["doctor", "clinic"]),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  days: z.number().int().min(1).max(14),
});

/** C7a: a patient's booking request and cancellation (docs/specs/clinic-c7a-at-clinic-booking.md §6). */
export const clinicBookInput = z.strictObject({
  profileId: uuid,
  clinicReference: z.string().regex(/^CLN-[A-Z2-9]{6}$/),
  doctorReference: z.string().regex(/^DOC-[A-Z2-9]{6}$/),
  startsAt: z.string().datetime({ offset: true }),
  expectedFeePaise: z.number().int().positive(),
});
/** DP3: one clinic, doctor and start, to hold or to check. */
export const visitTimeInput = clinicBookInput.pick({
  clinicReference: true,
  doctorReference: true,
  startsAt: true,
});
export const visitTimeCheckInput = clinicBookInput.omit({ profileId: true });
export const appointmentIdInput = z.strictObject({ id: uuid });
/** DP4 (docs/specs/doctor-dp4-saved-and-reviews.md): one saved doctor; a review's text (the database checks it again). */
export const doctorReferenceInput = clinicBookInput.shape.doctorReference;
export const REVIEW_MIN = 20;
export const REVIEW_MAX = 1000;
export const reviewInput = z.strictObject({ id: uuid, body: z.string().min(1).max(4000) });
/** DP4: a doctor asks HCQ to look at one published review. */
export const REVIEW_REPORT_CODES = [
  "private_details",
  "not_about_visit",
  "abusive",
  "untrue",
  "other",
] as const;
export const reviewReportInput = z.strictObject({
  workspaceId: uuid,
  id: uuid,
  version: z.number().int().min(1),
  code: z.enum(REVIEW_REPORT_CODES),
});
export const appointmentStatusInput = z.strictObject({
  workspaceId: uuid,
  id: uuid,
  status: z.enum(["checked_in", "completed", "no_show", "cancelled"]),
  code: z.enum(["patient_request", "doctor_unavailable", "clinic_closed", "other"]).nullable(),
});
export const rescheduleInput = z.strictObject({
  id: uuid,
  startsAt: z.string().datetime({ offset: true }),
  expectedFeePaise: z.number().int().positive(),
});

/**
 * C11 clinic photos (docs/specs/clinic-c11-tags-and-photos.md §6): the browser resizes every photo to a JPEG of
 * at most 2 MB before upload; the uploader confirms the content rule first. Limits are the database's.
 */
export const CLINIC_PHOTO_MAX = 8;
export const CLINIC_PHOTO_MAX_BYTES = 2_097_152;
export const CLINIC_PHOTO_SOURCE_MAX_BYTES = 15_728_640;
export const clinicPhotoStartInput = z.strictObject({
  workspaceId: uuid,
  size: z.number().int().min(1).max(CLINIC_PHOTO_MAX_BYTES),
  confirmed: z.literal(true),
});
export const clinicPhotoFileInput = z.strictObject({ workspaceId: uuid, fileId: uuid });
export const clinicPhotoInput = z.strictObject({ workspaceId: uuid, photoId: uuid });
export const clinicPhotoMoveInput = z.strictObject({
  workspaceId: uuid,
  photoId: uuid,
  direction: z.enum(["earlier", "later"]),
});
