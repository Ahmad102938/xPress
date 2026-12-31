import { publicOfferSchema, type PublicOffer } from "@acurexpress/core";
import type { ServerClient } from "@/features/auth/server/profile-guard";

/** OF1 (docs/specs/offers-of1-discounts.md §10): a visit's price as the database worked it out. Server-only. */
export type OfferRefusal =
  "not_valid" | "min_fee" | "first_visit_only" | "already_used" | "used_up" | "rate_limited";
export interface VisitPrice {
  feePaise: number;
  discountPaise: number;
  toPayPaise: number;
  offer: PublicOffer | null;
  /** The offer is kept together with the held time. */
  reserved: boolean;
  /** Why the code was not used. */
  refused: OfferRefusal | null;
  /** The code works, but the automatic offer takes more off, so that one stays. */
  betterKept: boolean;
}
/** What the booking page starts with. */
export interface VisitOffers extends VisitPrice {
  /** Some offer could work here, so a code can be entered. */
  accepting: boolean;
  /** Codes HCQ shows on the site that this person can use for this visit. */
  codes: PublicOffer[];
}

const REFUSALS = new Set<string>([
  "not_valid",
  "min_fee",
  "first_visit_only",
  "already_used",
  "used_up",
  "rate_limited",
]);
const whole = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** null when the lines do not add up or an offer cannot be read: then no price is shown but the fee. */
export function parseVisitPrice(raw: unknown): VisitPrice | null {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const { fee_paise: fee, discount_paise: discount, to_pay_paise: toPay } = r;
  if (!whole(fee) || !whole(discount) || !whole(toPay)) return null;
  if (fee - discount !== toPay || toPay <= 0) return null;
  const offer = discount > 0 ? publicOfferSchema.safeParse(r.offer) : null;
  if (offer && !offer.success) return null;
  return {
    feePaise: fee,
    discountPaise: discount,
    toPayPaise: toPay,
    offer: offer?.data ?? null,
    reserved: r.reserved === true,
    refused:
      typeof r.refused !== "string"
        ? null
        : REFUSALS.has(r.refused)
          ? (r.refused as OfferRefusal)
          : "not_valid",
    betterKept: r.better_kept === true,
  };
}

/** null on any failure, including a database without offers: the page then shows the fee and no offers. */
export async function loadVisitOffers(
  supabase: ServerClient,
  clinic: string,
  doctor: string,
): Promise<VisitOffers | null> {
  try {
    const { data, error } = await supabase.rpc("visit_offers", {
      p_clinic_reference: clinic,
      p_doctor_reference: doctor,
    });
    const price = error ? null : parseVisitPrice(data);
    if (!price) return null;
    const r = data as { accepting?: unknown; codes?: unknown };
    return {
      ...price,
      accepting: r.accepting === true,
      codes: (Array.isArray(r.codes) ? r.codes : []).flatMap((c) => {
        const code = publicOfferSchema.safeParse(c);
        return code.success && code.data.code ? [code.data] : [];
      }),
    };
  } catch {
    return null;
  }
}
