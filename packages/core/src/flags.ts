import { z } from "zod";

/**
 * Feature flags (docs/ACureXpress_Product_Context.md hard rule 11, §24 rule 8).
 *
 * - The four product flags (medicine sales, online prescribing, AI consultant, native-app features)
 *   default to false. Regulated services stay off until HCQ Care clears the launch gate.
 * - `shopNetwork` is a module switch for Phase 1 shop discovery (not a regulated service), so it
 *   defaults to true and can be turned off with FLAG_SHOP_NETWORK=false.
 * - Only "true" / "false" (case-insensitive) change a flag; anything else falls back to the default.
 * - Server-side env vars (no NEXT_PUBLIC_ prefix). Server components read them and pass booleans
 *   to client components as props. Never hard-code a flag value in a component.
 *   Changing a flag needs a rebuild/redeploy because public pages are prerendered.
 */
export const flagDefinitions = {
  medicineSales: { env: "FLAG_MEDICINE_SALES", default: false },
  onlinePrescribing: { env: "FLAG_ONLINE_PRESCRIBING", default: false },
  aiConsultant: { env: "FLAG_AI_CONSULTANT", default: false },
  nativeAppFeatures: { env: "FLAG_NATIVE_APP_FEATURES", default: false },
  shopNetwork: { env: "FLAG_SHOP_NETWORK", default: true },
  // C7a (docs/specs/clinic-c7a-at-clinic-booking.md): Book buttons and /book pages. Off until HCQ opens booking
  // (the database setting clinic_booking_open must also be on). BP0a: true in development and staging (.env.example);
  // production stays false until the launch gate (docs/specs/booking-bp0a.md §9). The admin app refuses to open
  // the switch while its own copy is false.
  clinicBooking: { env: "FLAG_CLINIC_BOOKING", default: false },
  // OF1 (docs/specs/offers-of1-discounts.md): offers and discounts on clinic visits. Off until all three apps can show a
  // reduced price; the database switch offers_open must also be on.
  offers: { env: "FLAG_OFFERS", default: false },
  // VID1 (docs/specs/consult-video-livekit.md §8): online video consultations. Off until HCQ clears the launch gate.
  onlineConsultation: { env: "FLAG_ONLINE_CONSULTATION", default: false },
} as const satisfies Record<string, { env: string; default: boolean }>;

export type FlagName = keyof typeof flagDefinitions;
export type Flags = Readonly<Record<FlagName, boolean>>;

const flagValue = z
  .string()
  .optional()
  .transform((value) => {
    const normalised = value?.trim().toLowerCase();
    if (normalised === "true") return true;
    if (normalised === "false") return false;
    return undefined;
  });

export function parseFlags(env: Record<string, string | undefined>): Flags {
  const result = {} as Record<FlagName, boolean>;
  for (const name of Object.keys(flagDefinitions) as FlagName[]) {
    const definition = flagDefinitions[name];
    result[name] = flagValue.parse(env[definition.env]) ?? definition.default;
  }
  return Object.freeze(result);
}

/** Current flags for this server process. */
export function getFlags(): Flags {
  return parseFlags(process.env);
}
