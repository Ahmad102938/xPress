import type { DirectoryType } from "@acurexpress/db/directory";

/**
 * Pure helpers for directory links (docs/specs/listing-l1-public-directory.md §6.1). Client-safe.
 */
export const DIRECTORY_PATHS = {
  shop: "/shops",
  clinic: "/clinics",
  independent_doctor: "/doctors",
} as const satisfies Record<DirectoryType, string>;

export type RowType = "shop" | "clinic" | "doctor";

export function rowTypeOf(type: DirectoryType): RowType {
  return type === "independent_doctor" ? "doctor" : type;
}

export function detailHref(type: RowType, reference: string): string {
  const base = type === "doctor" ? "/doctors" : type === "shop" ? "/shops" : "/clinics";
  return `${base}/${reference}`;
}

/** The public page of a doctor or clinic, or null when the reference can never be one. */
export function profileHref(
  type: "clinic" | "doctor",
  reference: string | null | undefined,
): string | null {
  const shape = type === "doctor" ? /^DOC-[A-Z2-9]{6}$/ : /^CLN-[A-Z2-9]{6}$/;
  return reference && shape.test(reference) ? detailHref(type, reference) : null;
}

/** The reference prefix each page accepts (a SHP- reference under /clinics is "not found"). */
export const REFERENCE_PREFIX = {
  shop: "SHP-",
  clinic: "CLN-",
  independent_doctor: "DOC-",
} as const;

/** Google Maps directions: by coordinates when a confirmed pin exists, else by the address text. */
export function directionsUrl(target: {
  lat?: number;
  lng?: number;
  address?: string;
}): string | null {
  const base = "https://www.google.com/maps/dir/?api=1&destination=";
  if (typeof target.lat === "number" && typeof target.lng === "number")
    return `${base}${target.lat.toFixed(6)},${target.lng.toFixed(6)}`;
  if (target.address && target.address.trim())
    return `${base}${encodeURIComponent(target.address.trim())}`;
  return null;
}

/** tel: link for an Indian mobile stored as +91XXXXXXXXXX; null for anything else. */
export function telHref(phone: string | undefined): string | null {
  return phone && /^\+91[6-9][0-9]{9}$/.test(phone) ? `tel:${phone}` : null;
}

/** Readable phone: +91 98765 43210. */
export function formatPhone(phone: string): string {
  const m = /^\+91([0-9]{5})([0-9]{5})$/.exec(phone);
  return m ? `+91 ${m[1]} ${m[2]}` : phone;
}

/** One address line from the parts that exist. */
export function addressText(a: {
  line1?: string;
  line2?: string;
  landmark?: string;
  city?: string;
  pincode?: string;
}): string {
  return [a.line1, a.line2, a.landmark, a.city, a.pincode]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(", ");
}

/** Search params of a list page: a 6-digit PIN or a city, optional name query, open now, cursor. */
export interface ListParams {
  pin: string | null;
  city: string | null;
  q: string | null;
  open: boolean;
  after: string | null;
}

export function parseListParams(sp: Record<string, string | string[] | undefined>): ListParams {
  const one = (key: string) => {
    const value = sp[key];
    return typeof value === "string" ? value.trim() : null;
  };
  // One "place" box: six digits are a PIN code, anything else a city.
  const place = one("place");
  const pin = one("pin") ?? (place && /^[0-9]{6}$/.test(place) ? place : null);
  const city = one("city") ?? (place && !/^[0-9]{6}$/.test(place) ? place : null);
  const q = one("q");
  return {
    pin: pin && /^[1-9][0-9]{5}$/.test(pin) ? pin : null,
    city: city && city.length >= 2 && city.length <= 60 ? city : null,
    q: q && q.length >= 2 && q.length <= 60 ? q : null,
    open: one("open") === "1",
    after: one("after"),
  };
}

/** The cursor from the URL, or null when absent or malformed. */
export function parseCursor(
  raw: string | null,
): { rank: number; name: string; ref: string } | null {
  if (!raw || raw.length > 400) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (
      value &&
      typeof value === "object" &&
      "rank" in value &&
      "name" in value &&
      "ref" in value &&
      typeof value.rank === "number" &&
      Number.isInteger(value.rank) &&
      value.rank >= 0 &&
      value.rank <= 2 &&
      typeof value.name === "string" &&
      value.name.length <= 200 &&
      typeof value.ref === "string" &&
      /^(SHP|CLN|DOC)-[A-Z2-9]{6}$/.test(value.ref)
    )
      return { rank: value.rank, name: value.name, ref: value.ref };
  } catch {
    return null;
  }
  return null;
}
