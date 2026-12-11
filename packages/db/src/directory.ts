import { z } from "zod";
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
const shopRow = baseRow.extend({
  type: z.literal("shop"),
  area: text.optional(),
  pincode: text.optional(),
  phone: text.optional(),
  open_now: z.boolean(),
  has_hours: z.boolean(),
});
const clinicRow = baseRow.extend({
  type: z.literal("clinic"),
  area: text.optional(),
  pincode: text.optional(),
  phone: text.optional(),
  specialities: z.array(text).optional(),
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
  clinicRow.extend({ address }),
  doctorRow,
]);
export type DirectoryEntry = z.infer<typeof directoryEntrySchema>;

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
