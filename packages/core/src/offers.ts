import { z } from "zod";
import { clinicBookInput, rescheduleInput, visitTimeInput } from "./partner/clinic-team";

/** OF1 (docs/specs/offers-of1-discounts.md): what a patient may see of an offer, as `offer_public_json` returns it. */
export const OFFER_REFERENCE = /^OFR-[A-Z2-9]{6}$/;
const paise = z.number().int().positive();
export const publicOfferSchema = z.object({
  reference: z.string().regex(OFFER_REFERENCE),
  kind: z.enum(["code", "automatic"]),
  code: z.string().optional(),
  title_en: z.string(),
  title_hi: z.string(),
  line_en: z.string().optional(),
  line_hi: z.string().optional(),
  /** A fixed amount, or a percentage with an optional cap. */
  amount_paise: paise.optional(),
  percent: z.number().positive().max(100).optional(),
  max_discount_paise: paise.optional(),
  min_fee_paise: paise.optional(),
  first_visit_only: z.boolean().default(false),
  ends_at: z.string(),
});
export type PublicOffer = z.infer<typeof publicOfferSchema>;

/** The setting `offer_max_share_bps` (changed only by a migration): a discount is at most half the fee. */
export const OFFER_MAX_SHARE_BPS = 5000;
/** The discount a moved visit keeps at the clinic's current fee: the same rule as `visit_move_internal`. */
export function keptDiscount(discountPaise: number, feePaise: number): number {
  const share = Math.floor(Math.floor((feePaise * OFFER_MAX_SHARE_BPS) / 10_000) / 100) * 100;
  return Math.max(Math.min(discountPaise, share, feePaise - 100), 0);
}

/** Try a code, or none: the automatic offer, if there is one. */
export const visitOfferInput = visitTimeInput.extend({
  code: z.string().trim().max(40).nullable(),
});
/** Book at the price that was shown; without an offer, the fee. */
export const visitBookInput = clinicBookInput.extend({
  offer: z
    .strictObject({ reference: z.string().regex(OFFER_REFERENCE), discountPaise: paise })
    .optional(),
});
/** Move a visit; `discountPaise` only for one booked with an offer: what it keeps (`keptDiscount`), even when that is 0. */
export const visitMoveInput = rescheduleInput.extend({
  discountPaise: z.number().int().nonnegative().optional(),
});
