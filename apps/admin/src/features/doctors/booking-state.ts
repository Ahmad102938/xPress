import { createClient } from "@acurexpress/db/server";

/**
 * BP0a B10.2: "Can patients book this doctor?" from `admin_doctor_booking_state` (partner.doctor.read; reads
 * switches only, no patient data, not audited). Unknown values are dropped; any error → null (the page says
 * it could not check).
 */
export const BOOKING_BLOCKS = [
  "global_closed",
  "doctor_switch_off",
  "doctor_hidden",
  "clinic_hidden",
  "link_not_live",
  "visits_off",
  "mode",
  "no_fee",
  "no_week",
] as const;
export type BookingBlock = (typeof BOOKING_BLOCKS)[number];

export interface DoctorBookingPlace {
  clinicReference: string;
  clinicName: string;
  bookable: boolean;
  firstBlock: BookingBlock | null;
  clinicReasons: string[];
  feePaise: number | null;
}

export interface DoctorBookingState {
  globalOpen: boolean;
  bookingEnabled: boolean;
  doctorReasons: string[];
  mode: "online" | "at_clinic" | "both";
  places: DoctorBookingPlace[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

export function parseDoctorBookingState(raw: unknown): DoctorBookingState | null {
  const r = obj(raw);
  if (typeof r.global_open !== "boolean" || typeof r.booking_enabled !== "boolean") return null;
  const mode = r.mode === "online" || r.mode === "at_clinic" ? r.mode : "both";
  const places = (Array.isArray(r.places) ? r.places : []).flatMap((x): DoctorBookingPlace[] => {
    const p = obj(x);
    if (typeof p.clinic_reference !== "string") return [];
    const block = (BOOKING_BLOCKS as readonly unknown[]).includes(p.first_block)
      ? (p.first_block as BookingBlock)
      : null;
    return [
      {
        clinicReference: p.clinic_reference,
        clinicName: typeof p.clinic_name === "string" ? p.clinic_name : p.clinic_reference,
        // Fail closed: "bookable" needs the flag true and no blocking reason.
        bookable: p.bookable === true && block === null,
        firstBlock: block,
        clinicReasons: strings(p.clinic_reasons),
        feePaise: typeof p.fee_paise === "number" ? p.fee_paise : null,
      },
    ];
  });
  return {
    globalOpen: r.global_open,
    bookingEnabled: r.booking_enabled,
    doctorReasons: strings(r.doctor_reasons),
    mode,
    places,
  };
}

export async function doctorBookingState(partnerId: string): Promise<DoctorBookingState | null> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("admin_doctor_booking_state", {
      p_doctor: partnerId,
    });
    if (error) return null;
    return parseDoctorBookingState(data);
  } catch {
    return null;
  }
}
