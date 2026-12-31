import { inr, type Offer } from "./model";

/** "₹100 off", or "20 % off, up to ₹200". */
export function offerValue(
  o: Pick<Offer, "amountPaise" | "percent" | "maxDiscountPaise">,
  t: (key: "valueAmount" | "valuePercent", v: Record<string, string>) => string,
): string {
  return o.percent !== null
    ? t("valuePercent", { percent: String(o.percent), max: inr(o.maxDiscountPaise ?? 0) })
    : t("valueAmount", { amount: inr(o.amountPaise ?? 0) });
}
