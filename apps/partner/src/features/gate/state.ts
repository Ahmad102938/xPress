import type { PartnerGateInput } from "@acurexpress/core";

/** The JSON my_partner_state() returns (docs/specs/partner-t3-applications.md §6.11). */
export interface MyPartnerState {
  has_account_profile?: boolean;
  has_current_terms?: boolean;
  needs_step_up?: boolean;
  recent_sign_in?: boolean;
  has_partner_role?: boolean;
  onboarding_open?: boolean;
  agreement_current?: boolean;
  listing_current?: boolean;
  review_working_days?: number | null;
  application?: {
    id: string;
    status: string;
    partner_type: string;
    review_round: number;
    submitted_at: string | null;
    reviewed_at: string | null;
    decision_reason: string | null;
    withdrawn: boolean;
  } | null;
}

/** Maps the RPC result to the pure gate input (fails closed on missing fields). */
export function toGateInput(raw: MyPartnerState | null): PartnerGateInput {
  return {
    signedIn: true,
    unavailable: false,
    needsStepUp: raw?.needs_step_up === true,
    hasAccountProfile: raw?.has_account_profile === true,
    hasCurrentTerms: raw?.has_current_terms === true,
    onboardingOpen: raw?.onboarding_open === true,
    hasPartnerRole: raw?.has_partner_role === true,
    applicationStatus: raw?.application?.status ?? null,
  };
}
