import { OFFER_MAX_SHARE_BPS, type PublicOffer } from "@acurexpress/core";

/**
 * What an offer card may promise. A fixed amount can be cut by the "at most half the fee" rule, so it is "up to" unless the
 * lowest fee allowed already gives all of it. `paise` beside a percentage is its cap (0: none).
 */
export function offerSaving(
  o: Partial<
    Pick<PublicOffer, "amount_paise" | "percent" | "max_discount_paise" | "min_fee_paise">
  >,
): { percent?: number; paise: number; upTo: boolean } | null {
  if (o.percent) return { percent: o.percent, paise: o.max_discount_paise ?? 0, upTo: false };
  if (!o.amount_paise) return null;
  const sure = ((o.min_fee_paise ?? 0) * OFFER_MAX_SHARE_BPS) / 10_000;
  return { paise: o.amount_paise, upTo: sure < o.amount_paise };
}
