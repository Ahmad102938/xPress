import type { PublicOffer } from "@acurexpress/core";
import type { DirectoryEntry, DirectoryPlaces, SiteOffer } from "@acurexpress/db/directory";
import { cardAction, closedWithoutEnd, type CardAction } from "../clinic/card";
import type { DayStateOf } from "@/features/appointments/booking/slots";
import { istNow } from "../clinic/time";
import { addressText } from "../links";

/**
 * DP2: pure rules for the public doctor page (docs/design/doctor-profile). Everything comes from public fields; a
 * section, tab or question without data is left out.
 */
export type DoctorEntry = Extract<DirectoryEntry, { type: "doctor" }>;
export type DoctorPlaces = Extract<DirectoryPlaces, { type: "doctor" }>;
export type PlaceClinic = DoctorPlaces["clinics"][number];

/** One clinic in the booking panel, ready for a client component (plain data only). */
export interface BookingClinic {
  reference: string;
  name: string;
  city: string | null;
  feePaise: number | null;
  action: CardAction;
  /** Free times (ISO, in order), only for a clinic that takes bookings. */
  starts: string[];
  /** Why a day has none (DP3). */
  states: DayStateOf[];
  /** The configured notice for cancelling; unknown: nothing is said about it. */
  cancelMinutes?: number | undefined;
  /** OF1: an offer shown on the site that applies here (the one ending first). */
  offer?: PublicOffer | undefined;
}
/** One clinic's times as read by server.ts. */
export interface VisitTimesRead {
  cancelMinutes?: number | undefined;
  starts: string[];
  states: DayStateOf[];
}

export const nextTime = (c: BookingClinic): string | null =>
  c.action === "book" ? (c.starts[0] ?? null) : null;

export function bookingClinics(
  clinics: PlaceClinic[],
  o: { open: boolean; now: Date; times: Record<string, VisitTimesRead>; offers?: SiteOffer[] },
): BookingClinic[] {
  return clinics.map((c) => {
    const action = cardAction(c, {
      open: o.open,
      closedWithoutEnd: closedWithoutEnd(c.closure, o.now),
    });
    const read = action === "book" ? o.times[c.reference] : undefined;
    return {
      reference: c.reference,
      name: c.name,
      city: c.city ?? null,
      feePaise: c.fee_paise ?? null,
      action,
      // The list is cached for a minute: never offer a time that has passed.
      starts: (read?.starts ?? []).filter((s) => new Date(s) > o.now),
      states: read?.states ?? [],
      cancelMinutes: read?.cancelMinutes,
      offer:
        action === "book"
          ? o.offers?.find((x) => x.clinics.includes(c.reference) && new Date(x.ends_at) > o.now)
          : undefined,
    };
  });
}

/** The clinic chosen first: the one with the soonest free time, else one that takes bookings, else the first. */
export function firstChoice(clinics: BookingClinic[]): BookingClinic | null {
  const free = clinics
    .filter((c) => nextTime(c))
    .sort((a, b) => Date.parse(nextTime(a) ?? "") - Date.parse(nextTime(b) ?? ""));
  return free[0] ?? clinics.find((c) => c.action === "book") ?? clinics[0] ?? null;
}

export interface TimelineItem {
  kind: "work" | "study";
  title: string;
  place: string;
  from: number | null;
  /** null: still there. */
  to: number | null;
}

/** Work first, then study, each newest first. */
export function timeline(entry: Pick<DoctorEntry, "experience" | "education">): TimelineItem[] {
  const now = Infinity;
  const work = (entry.experience ?? [])
    .map((e) => ({
      kind: "work" as const,
      title: e.role,
      place: e.place,
      from: e.start_year,
      to: e.end_year ?? null,
    }))
    .sort((a, b) => (b.to ?? now) - (a.to ?? now) || b.from - a.from);
  const study = (entry.education ?? [])
    .map((e) => ({
      kind: "study" as const,
      title: e.degree,
      place: e.institution,
      from: e.start_year ?? null,
      to: e.end_year,
    }))
    .sort((a, b) => b.to - a.to);
  return [...work, ...study];
}

export type SectionId = "about" | "clinics" | "reviews" | "education" | "faqs";
export function sectionIds(has: Record<SectionId, boolean>): SectionId[] {
  return (["about", "clinics", "reviews", "education", "faqs"] as const).filter((id) => has[id]);
}

export type Faq =
  | { id: "where"; places: { name: string; address: string }[] }
  | { id: "fee"; fees: { name: string; paise: number }[]; same: boolean }
  | { id: "languages"; languages: string[] }
  | { id: "online"; offers: boolean };

/** Questions answered from real fields only. */
export function faqs(entry: DoctorEntry, clinics: PlaceClinic[]): Faq[] {
  const out: Faq[] = [];
  if (clinics.length > 0)
    out.push({
      id: "where",
      places: clinics.map((c) => ({
        name: c.name,
        address: c.address ? addressText(c.address) : (c.city ?? ""),
      })),
    });
  const fees = clinics.flatMap((c) =>
    c.fee_paise === undefined ? [] : [{ name: c.name, paise: c.fee_paise }],
  );
  if (fees.length > 0)
    out.push({
      id: "fee",
      fees,
      // One amount is stated for every visit only when every clinic charges it.
      same: fees.length === clinics.length && new Set(fees.map((f) => f.paise)).size === 1,
    });
  if (entry.languages && entry.languages.length > 0)
    out.push({ id: "languages", languages: entry.languages });
  if (entry.consult_mode) out.push({ id: "online", offers: entry.consult_mode !== "at_clinic" });
  return out;
}

/** The city shown on the page: a live clinic's, else the registered one. Never for an online-only doctor. */
export function doctorCity(entry: DoctorEntry): string | null {
  if (entry.location === "online" || entry.online_only) return null;
  return entry.clinic_cities?.[0] ?? entry.city ?? null;
}

/** Whole IST days from `now` to an instant: 0 today, 1 tomorrow. */
export function dayOffset(iso: string, now: Date): number {
  const day = (d: Date) => Date.parse(`${istNow(d).date}T00:00:00Z`) / 86_400_000;
  return day(new Date(iso)) - day(now);
}
