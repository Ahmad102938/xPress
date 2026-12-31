import { getFlags } from "@acurexpress/core";

/** OF1 (docs/specs/offers-of1-discounts.md): FLAG_OFFERS hides the opt-in only. Reduced prices always show. */
export const offersOn = () => getFlags().offers;
