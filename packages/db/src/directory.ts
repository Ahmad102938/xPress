import { z } from "zod";
import {
  JPEG_HEAD_BYTES,
  photoHeaderOk,
  publicOfferSchema,
  readJpegHeader,
} from "@acurexpress/core";
import { createAdminClient } from "./admin";
import { within } from "./auth/limiter";
import { clientIp, limiterKey } from "./auth/rate-limit";

/**
 * SERVER-ONLY public directory reads (`@acurexpress/db/directory`, docs/specs/listing-l1-public-directory.md
 * §4.4, §6.2). The directory_* database functions are granted to service_role only (L-8), so the patient
 * site reads them here, behind a per-visitor rate limit, and never from the browser. Every payload is
 * parsed; unknown shapes fail closed. Returns public data only (the database decides what is public).
 */

export const DIRECTORY_TYPES = ["shop", "clinic", "independent_doctor"] as const;
export type DirectoryType = (typeof DIRECTORY_TYPES)[number];

const text = z.string();
const hours = z.record(z.string(), z.array(z.tuple([z.string(), z.string()])));

const baseRow = z.object({
  reference: z.string().regex(/^(SHP|CLN|DOC)-[A-Z2-9]{6}$/),
  name: text,
  city: text.optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  // L1.1 §16.1: only on rows from directory_nearest.
  distance_km: z.number().optional(),
});
/** C2b-3c, S-UI1c: references whose approved logo the web serves (clinics and shops). */
export const LOGO_REFERENCE = /^(CLN|SHP)-[A-Z2-9]{6}$/;
const logoKey = z
  .string()
  .regex(/^[0-9a-f]{8}$/)
  .optional();

const shopRow = baseRow.extend({
  type: z.literal("shop"),
  area: text.optional(),
  pincode: text.optional(),
  phone: text.optional(),
  open_now: z.boolean(),
  has_hours: z.boolean(),
  // S-UI1c: cache key of the approved logo (served by /api/directory/logo/<reference>).
  logo: logoKey,
});
const clinicRow = baseRow.extend({
  type: z.literal("clinic"),
  area: text.optional(),
  pincode: text.optional(),
  phone: text.optional(),
  specialities: z.array(text).optional(),
  // C2b-1: optional so rows from a database without the clinic hours migration still parse.
  open_now: z.boolean().optional(),
  has_hours: z.boolean().optional(),
  // C2b-3c: cache key of the approved logo (served by /api/directory/logo/<reference>).
  logo: logoKey,
});
const doctorRow = baseRow.extend({
  type: z.literal("doctor"),
  speciality: text.optional(),
  qualifications: text.optional(),
  years_experience: z.number().optional(),
  languages: z.array(text).optional(),
  consult_mode: z.enum(["online", "at_clinic", "both"]).optional(),
  online_only: z.boolean(),
  badge: z.literal("registered"),
  // C3b-1: present only while the doctor is A-CureXpress Verified. The badge shown is chosen from this alone.
  verification: z.object({ checked: z.array(z.string()), valid_until: z.string() }).optional(),
  // DP1: cache key of the approved photo (served by the doctor page, DP2).
  photo: logoKey,
  // BP0a B2: where patients see the doctor (cities of live listed clinics, else the registered address).
  clinic_cities: z.array(text).optional(),
  location: z.enum(["clinics", "registered", "online"]).optional(),
});
export const directoryRowSchema = z.discriminatedUnion("type", [shopRow, clinicRow, doctorRow]);
export type DirectoryRow = z.infer<typeof directoryRowSchema>;

const address = z.object({
  line1: text.optional(),
  line2: text.optional(),
  landmark: text.optional(),
  city: text.optional(),
  state_code: text.optional(),
  pincode: text.optional(),
});
const specialDay = z.object({
  on_date: z.string(),
  label: text,
  closed: z.boolean(),
  intervals: z.array(z.tuple([z.string(), z.string()])),
});
export const directoryEntrySchema = z.discriminatedUnion("type", [
  shopRow.extend({
    address,
    hours,
    special_days: z.array(
      z.object({
        on_date: z.string(),
        label: text,
        closed: z.boolean(),
        intervals: z.array(z.tuple([z.string(), z.string()])),
      }),
    ),
    closure: z.object({ starts_on: z.string(), ends_on: z.string().optional() }).optional(),
    licence_checked_on: z.string().optional(),
  }),
  clinicRow.extend({
    address,
    // C2b-1: the clinic's hours and its own profile (all optional; absent before the clinic sets them).
    hours: hours.optional(),
    special_days: z
      .array(
        z.object({
          on_date: z.string(),
          label: text,
          closed: z.boolean(),
          intervals: z.array(z.tuple([z.string(), z.string()])),
        }),
      )
      .optional(),
    closure: z.object({ starts_on: z.string(), ends_on: z.string().optional() }).optional(),
    description: text.optional(),
    facilities: z.array(text).optional(),
    accessibility: z.array(text).optional(),
    appointment_instructions: text.optional(),
    // C11 (docs/specs/clinic-c11-tags-and-photos.md §5.4, §6.5): the clinic's own tags and its visible photos, in
    // order (absent when there are none, and from databases before C11).
    custom_facilities: z.array(text).max(10).optional(),
    custom_accessibility: z.array(text).max(10).optional(),
    photos: z
      .array(z.object({ id: z.string().uuid() }))
      .max(8)
      .optional(),
  }),
  // C3a: the doctor's own biography (optional; older databases send none).
  doctorRow.extend({
    biography: text.optional(),
    // DP1 (docs/specs/doctor-dp1-profile-details.md): nulls are omitted, so no end_year means present.
    registration: z
      .object({
        number: text.optional(),
        council: text.optional(),
        year: z.number().int().optional(),
      })
      .optional(),
    conditions: z.array(z.object({ slug: text, en: text, hi: text })).optional(),
    education: z
      .array(
        z.object({
          degree: text,
          institution: text,
          start_year: z.number().int().nullish(),
          end_year: z.number().int(),
        }),
      )
      .optional(),
    experience: z
      .array(
        z.object({
          role: text,
          place: text,
          start_year: z.number().int(),
          end_year: z.number().int().nullish(),
        }),
      )
      .optional(),
  }),
]);
export type DirectoryEntry = z.infer<typeof directoryEntrySchema>;

/**
 * C6 (docs/specs/clinic-c6-public-roster.md §5): the public places of a clinic (its doctors) or of a doctor
 * (clinics and online). Every field but the reference and name is optional; unknown keys are ignored.
 */
const placeWeek = hours.optional();
export const directoryPlacesSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("clinic"),
    total: z.number().int().min(0).optional(),
    doctors: z.array(
      z.object({
        reference: z.string().regex(/^DOC-[A-Z2-9]{6}$/),
        name: text,
        speciality: text.optional(),
        verified: z.boolean().optional(),
        fee_paise: z.number().int().positive().optional(),
        week: placeWeek,
        // BP0a B1: the database would accept a booking here (the global switch is read apart).
        bookable: z.boolean().optional(),
      }),
    ),
  }),
  z.object({
    type: z.literal("doctor"),
    clinics: z.array(
      z.object({
        reference: z.string().regex(/^CLN-[A-Z2-9]{6}$/),
        name: text,
        city: text.optional(),
        fee_paise: z.number().int().positive().optional(),
        week: placeWeek,
        bookable: z.boolean().optional(), // BP0a B1
        closure: z.object({ starts_on: z.string(), ends_on: z.string().optional() }).optional(),
        // DP1: the clinic's own public details (hours are the clinic's; `week` is the doctor's there).
        address: address.optional(),
        lat: z.number().optional(),
        lng: z.number().optional(),
        open_now: z.boolean().optional(),
        has_hours: z.boolean().optional(),
        hours: hours.optional(),
        special_days: z.array(specialDay).optional(),
        logo: logoKey,
      }),
    ),
    online: z
      .object({ fee_paise: z.number().int().positive().optional(), week: placeWeek })
      .nullable()
      .optional(),
  }),
]);
export type DirectoryPlaces = z.infer<typeof directoryPlacesSchema>;

export const directoryCursorSchema = z.object({
  rank: z.number().int().min(0).max(2),
  name: z.string().max(200),
  ref: z.string().regex(/^(SHP|CLN|DOC)-[A-Z2-9]{6}$/),
});
export type DirectoryCursor = z.infer<typeof directoryCursorSchema>;
const pageSchema = z.object({
  rows: z.array(directoryRowSchema),
  next: directoryCursorSchema.nullable(),
});
export type DirectoryPage = z.infer<typeof pageSchema>;

export interface DirectoryQuery {
  type: DirectoryType;
  pincode?: string | null;
  city?: string | null;
  query?: string | null;
  openNow?: boolean;
  after?: DirectoryCursor | null;
  limit?: number;
}

/** One counted request for this visitor: true = allowed, false = over the limit, "error" = limiter down. */
export async function directoryRequestAllowed(
  headers: Pick<Headers, "get">,
): Promise<boolean | "error"> {
  const ip = clientIp(headers);
  return within([{ limit: "directoryPerIp", key: limiterKey("directoryPerIp", ip) }]);
}

/** C2b-3c: one counted logo request for this visitor (its own limit, so images never eat search reads; 600/min
 * per IP is enough for clinic and shop cards). */
export async function directoryLogoAllowed(
  headers: Pick<Headers, "get">,
): Promise<boolean | "error"> {
  const ip = clientIp(headers);
  return within([{ limit: "directoryLogoPerIp", key: limiterKey("directoryLogoPerIp", ip) }]);
}

/** C11: one counted photo request for this visitor (its own limit, like logos). */
export async function directoryPhotoAllowed(
  headers: Pick<Headers, "get">,
): Promise<boolean | "error"> {
  const ip = clientIp(headers);
  return within([{ limit: "directoryPhotoPerIp", key: limiterKey("directoryPhotoPerIp", ip) }]);
}

/** C11: clinic references and photo ids (the clinic_photos id, never the file id) the web serves. */
export const PHOTO_REFERENCE = /^CLN-[A-Z2-9]{6}$/;
export const PHOTO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// C11 §6.3: photos are re-encoded to at most 2 MB before upload.
export const PHOTO_MAX_BYTES = 2_097_152;

/**
 * C11: a visible photo of a listed clinic as JPEG bytes, or null (unknown, unlisted, hidden, removed, or any
 * failure). The path comes only from the database (directory_clinic_photo).
 */
export async function directoryPhoto(
  reference: string,
  photoId: string,
): Promise<{ bytes: ArrayBuffer; mime: "image/jpeg" } | null> {
  if (!PHOTO_REFERENCE.test(reference) || !PHOTO_ID.test(photoId)) return null;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("directory_clinic_photo", {
      p_reference: reference,
      p_photo: photoId,
    });
    if (error || !data || typeof data !== "object") return null;
    const { path, mime } = data as { path?: unknown; mime?: unknown };
    if (typeof path !== "string" || mime !== "image/jpeg") return null;
    const file = await admin.storage.from("partner-documents").download(path);
    if (file.error || !file.data || file.data.size > PHOTO_MAX_BYTES) return null;
    const bytes = await file.data.arrayBuffer();
    // JPEG signature: never serve stored bytes that are not what the database says.
    const head = new Uint8Array(bytes, 0, Math.min(3, bytes.byteLength));
    if (head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) return null;
    return { bytes, mime };
  } catch {
    return null;
  }
}

/** DP2: doctor references whose approved photo the web serves. */
export const DOCTOR_REFERENCE = /^DOC-[A-Z2-9]{6}$/;

/**
 * DP2 (docs/specs/doctor-dp1-profile-details.md §13): a listed doctor's approved photo as JPEG bytes, or null (unknown,
 * unlisted, no photo, or any failure). The header check is repeated here, so a file that still carries location data or
 * is too large to decode safely is never served, whatever was approved.
 */
export async function directoryDoctorPhoto(
  reference: string,
): Promise<{ bytes: ArrayBuffer; mime: "image/jpeg" } | null> {
  if (!DOCTOR_REFERENCE.test(reference)) return null;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("directory_doctor_photo", { p_reference: reference });
    if (error || !data || typeof data !== "object") return null;
    const { path, mime } = data as { path?: unknown; mime?: unknown };
    if (typeof path !== "string" || mime !== "image/jpeg") return null;
    const file = await admin.storage.from("partner-documents").download(path);
    if (file.error || !file.data || file.data.size > PHOTO_MAX_BYTES) return null;
    const bytes = await file.data.arrayBuffer();
    const head = new Uint8Array(bytes, 0, Math.min(JPEG_HEAD_BYTES, bytes.byteLength));
    return photoHeaderOk(readJpegHeader(head)) ? { bytes, mime } : null;
  } catch {
    return null;
  }
}

/** DP2: up to 3 other listed doctors in the same city, same speciality first (the database orders them). */
export const similarDoctorsSchema = z.object({
  doctors: z
    .array(
      z.object({
        reference: z.string().regex(DOCTOR_REFERENCE),
        name: text,
        photo: logoKey,
        speciality: text.optional(),
        verified: z.boolean().optional(),
        fee_paise: z.number().int().positive().optional(),
        next_slot: z.string().optional(),
      }),
    )
    .max(3),
});
export type SimilarDoctor = z.infer<typeof similarDoctorsSchema>["doctors"][number];

/** [] when there are none or on any failure: the section is then hidden. */
export async function getSimilarDoctors(reference: string): Promise<SimilarDoctor[]> {
  if (!DOCTOR_REFERENCE.test(reference)) return [];
  try {
    const { data, error } = await createAdminClient().rpc("directory_similar_doctors", {
      p_reference: reference,
    });
    if (error) return [];
    const parsed = similarDoctorsSchema.safeParse(data);
    return parsed.success ? parsed.data.doctors : [];
  } catch {
    return [];
  }
}

/** DP4: a listed doctor's approved reviews. Strict: a payload with any other key is refused, never shown. */
export const doctorReviewsSchema = z.object({
  reviews: z
    .array(
      z.strictObject({
        name: text.max(30).optional(),
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
        body: text.min(1).max(1000),
      }),
    )
    .max(50),
});
export type DoctorReview = z.infer<typeof doctorReviewsSchema>["reviews"][number];

/** [] when there are none or on any failure: the section and its tab are then hidden. */
export async function getDoctorReviews(reference: string): Promise<DoctorReview[]> {
  if (!DOCTOR_REFERENCE.test(reference)) return [];
  try {
    const { data, error } = await createAdminClient().rpc("directory_doctor_reviews", {
      p_reference: reference,
    });
    if (error) return [];
    const parsed = doctorReviewsSchema.safeParse(data);
    return parsed.success ? parsed.data.reviews : [];
  } catch {
    return [];
  }
}

/** OF1: offers marked for the site that somebody can still use; for one doctor, with the clinics where they apply. */
export const siteOffersSchema = z
  .array(publicOfferSchema.extend({ clinics: z.array(text).default([]) }))
  .max(12);
export type SiteOffer = z.infer<typeof siteOffersSchema>[number];

/** [] when there are none or on any failure (including a database without offers): nothing is then shown. */
export async function getSiteOffers(doctorReference: string | null): Promise<SiteOffer[]> {
  if (doctorReference !== null && !DOCTOR_REFERENCE.test(doctorReference)) return [];
  try {
    const { data, error } = await createAdminClient().rpc(
      "directory_offers",
      doctorReference === null ? {} : { p_doctor_reference: doctorReference },
    );
    if (error) return [];
    const parsed = siteOffersSchema.safeParse(data);
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

// S-UI1c: shop logos may be up to 5 MB (start_shop_file); clinic logos stay capped at 2 MB on upload.
export const LOGO_MAX_BYTES = 5_242_880;

/**
 * C2b-3c, S-UI1c: the approved logo of a listed clinic or shop as bytes, or null (unknown, unlisted, no logo, or any
 * failure). The path comes only from the database (directory_logo); the type is the declared one.
 */
export async function directoryLogo(
  reference: string,
): Promise<{ bytes: ArrayBuffer; mime: "image/jpeg" | "image/png" } | null> {
  if (!LOGO_REFERENCE.test(reference)) return null;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("directory_logo", { p_reference: reference });
    if (error || !data || typeof data !== "object") return null;
    const { path, mime } = data as { path?: unknown; mime?: unknown };
    if (typeof path !== "string" || (mime !== "image/jpeg" && mime !== "image/png")) return null;
    const file = await admin.storage.from("partner-documents").download(path);
    if (file.error || !file.data || file.data.size > LOGO_MAX_BYTES) return null;
    return { bytes: await file.data.arrayBuffer(), mime };
  } catch {
    return null;
  }
}

/** A page of listed partners, or null on any failure (the page shows its error state). */
export async function searchDirectory(q: DirectoryQuery): Promise<DirectoryPage | null> {
  try {
    const { data, error } = await createAdminClient().rpc("directory_search", {
      p_type: q.type,
      p_pincode: q.pincode ?? undefined,
      p_city: q.city ?? undefined,
      p_query: q.query ?? undefined,
      p_open_now: q.openNow ?? false,
      p_after: q.after ?? undefined,
      p_limit: q.limit ?? 20,
    });
    if (error) return null;
    const parsed = pageSchema.safeParse(data);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** One listed partner by public reference: the entry, "missing" (not listed), or null on failure. */
export async function getDirectoryEntry(
  reference: string,
): Promise<DirectoryEntry | "missing" | null> {
  if (!/^(SHP|CLN|DOC)-[A-Z2-9]{6}$/.test(reference)) return "missing";
  try {
    const { data, error } = await createAdminClient().rpc("directory_entry", {
      p_reference: reference,
    });
    if (error) return null;
    if (data === null) return "missing";
    const parsed = directoryEntrySchema.safeParse(data);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** C6: the public places of a listed clinic or doctor; null on any failure or when not listed. */
export async function getDirectoryPlaces(reference: string): Promise<DirectoryPlaces | null> {
  if (!/^(CLN|DOC)-[A-Z2-9]{6}$/.test(reference)) return null;
  try {
    const { data, error } = await (
      createAdminClient().rpc as unknown as (
        fn: string,
        args: Record<string, unknown>,
      ) => PromiseLike<{ data: unknown; error: unknown }>
    )("directory_places", { p_reference: reference });
    if (error || data === null) return null;
    const parsed = directoryPlacesSchema.safeParse(data);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** C7a: free times of a doctor at a clinic for the booking page (bookable false when booking is not open). */
export const freeSlotsSchema = z.object({
  bookable: z.boolean(),
  fee_paise: z.number().int().positive().optional(),
  cancel_notice_minutes: z.number().int().optional(),
  slots: z.array(z.object({ starts_at: z.string(), ends_at: z.string() })),
  // DP3: open, full, over (too late to book that day) or closed (never says why). Missing on an older database.
  days: z
    .array(z.object({ date: z.string(), state: z.enum(["open", "full", "over", "closed"]) }))
    .optional(),
  // BP0a B10.3: why there are no slots, in order: closed, not_bookable, no_fee, bad_range.
  reason: z.enum(["closed", "not_bookable", "no_fee", "bad_range"]).optional(),
});
export type FreeSlots = z.infer<typeof freeSlotsSchema>;

export async function getFreeSlots(
  clinicReference: string,
  doctorReference: string,
  from: string,
  days: number,
): Promise<FreeSlots | null> {
  if (!/^CLN-[A-Z2-9]{6}$/.test(clinicReference) || !/^DOC-[A-Z2-9]{6}$/.test(doctorReference))
    return null;
  try {
    const { data, error } = await (
      createAdminClient().rpc as unknown as (
        fn: string,
        args: Record<string, unknown>,
      ) => PromiseLike<{ data: unknown; error: unknown }>
    )("directory_free_slots", {
      p_clinic_reference: clinicReference,
      p_doctor_reference: doctorReference,
      p_from: from,
      p_days: days,
    });
    if (error) return null;
    const parsed = freeSlotsSchema.safeParse(data);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * BP0a B1: the database switch for clinic booking (one boolean, no listing data, so no visitor limit).
 * Fails closed: any error reads as closed. Never call it inside "use cache": it must be read per request.
 */
export async function getBookingOpen(): Promise<boolean> {
  try {
    const { data, error } = await (
      createAdminClient().rpc as unknown as (
        fn: string,
        args: Record<string, unknown>,
      ) => PromiseLike<{ data: unknown; error: unknown }>
    )("booking_open", {});
    return !error && data === true;
  } catch {
    return false;
  }
}

/** Up to 8 cities with listings of a type, for the empty state; [] on failure. */
export async function directoryCities(
  type: DirectoryType,
): Promise<{ city: string; listings: number }[]> {
  try {
    const { data, error } = await createAdminClient().rpc("directory_cities", { p_type: type });
    if (error || !data) return [];
    return data.map((row) => ({ city: row.city, listings: row.listings }));
  } catch {
    return [];
  }
}

const rowsSchema = z.array(directoryRowSchema);

/**
 * L1.1 §16.1: up to 10 listed shops or clinics with a confirmed pin within 300 km of an origin (a geocoded
 * PIN, never the visitor's device), nearest first with distance_km; null on failure.
 */
export async function nearestDirectory(
  type: "shop" | "clinic",
  origin: { lat: number; lng: number },
  limit = 10,
): Promise<DirectoryRow[] | null> {
  try {
    const { data, error } = await createAdminClient().rpc("directory_nearest", {
      p_type: type,
      p_lat: origin.lat,
      p_lng: origin.lng,
      p_limit: limit,
    });
    if (error) return null;
    const parsed = rowsSchema.safeParse(data);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** L1.1 §16.2: listed doctors who consult online, from anywhere (optional name prefix); null on failure. */
export async function onlineDoctors(
  query?: string | null,
  limit = 20,
): Promise<DirectoryRow[] | null> {
  try {
    const { data, error } = await createAdminClient().rpc("directory_online_doctors", {
      p_limit: limit,
      ...(query ? { p_query: query } : {}),
    });
    if (error) return null;
    const parsed = rowsSchema.safeParse(data);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
