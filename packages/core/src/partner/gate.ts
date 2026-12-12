/**
 * The partner gate as pure functions (docs/specs/partner-t5-screens.md §4, T5-7). The proxy, every
 * page and every action use these, so where a user belongs is decided in one tested place.
 */

export interface PartnerGateInput {
  signedIn: boolean;
  /** An RPC failed; never treated as "allowed". */
  unavailable: boolean;
  needsStepUp: boolean;
  hasAccountProfile: boolean;
  hasCurrentTerms: boolean;
  onboardingOpen: boolean;
  hasPartnerRole: boolean;
  /** Status of the active application, else the latest rejected one, else null. */
  applicationStatus: string | null;
  /**
   * C2a (docs/specs/clinic-c2a-record-and-team.md §6.6): an active clinic membership or an open invitation
   * (my_team_state().has_team). Optional so older callers fail closed (false).
   */
  teamMember?: boolean;
}

/** Page groups. Each private page belongs to exactly one. */
export type PartnerPageGroup =
  "signup_finish" | "onboarding_start" | "onboarding_edit" | "onboarding_status" | "dashboard";

const EDITABLE = new Set(["draft", "needs_changes"]);
const STATUS = new Set(["submitted", "under_review", "rejected", "suspended"]);

/** The page group a (locale-free) path belongs to, or null for a public path. */
export function pageGroupForPath(path: string): PartnerPageGroup | null {
  const p = path.length > 1 ? path.replace(/\/+$/, "") : path;
  if (p === "/signup/finish") return "signup_finish";
  if (p === "/onboarding/start") return "onboarding_start";
  if (p === "/onboarding/status") return "onboarding_status";
  if (p === "/onboarding" || p === "/onboarding/documents" || p === "/onboarding/review")
    return "onboarding_edit";
  if (p === "/dashboard") return "dashboard";
  return null;
}

/** The page groups this user may open (empty when signed out, unavailable or stepping up). */
export function allowedGroupsFor(input: PartnerGateInput): PartnerPageGroup[] {
  if (input.unavailable || !input.signedIn || input.needsStepUp) return [];
  if (!input.hasAccountProfile || !input.hasCurrentTerms) {
    return input.onboardingOpen || input.teamMember === true ? ["signup_finish"] : [];
  }
  const own = ownGroupsFor(input);
  // C2a: a clinic team member (or invitee) may also open the portal.
  return input.teamMember === true && !own.includes("dashboard") ? [...own, "dashboard"] : own;
}

function ownGroupsFor(input: PartnerGateInput): PartnerPageGroup[] {
  const status = input.applicationStatus;
  if (status === null) return input.onboardingOpen ? ["onboarding_start"] : [];
  if (EDITABLE.has(status)) return ["onboarding_edit"];
  if (status === "approved") return input.hasPartnerRole ? ["dashboard"] : ["onboarding_status"];
  if (status === "rejected")
    return input.onboardingOpen ? ["onboarding_status", "onboarding_start"] : ["onboarding_status"];
  if (STATUS.has(status)) return ["onboarding_status"];
  return [];
}

/**
 * Where this user belongs (rules read top to bottom; the first match wins). `path` is the
 * locale-free path being opened, used for ?next= on sign-in and step-up redirects. Returns a
 * locale-free path; "/error" means the gate could not be read.
 */
export function resolvePartnerDestination(input: PartnerGateInput, path: string): string {
  const next = encodeURIComponent(path);
  if (input.unavailable) return "/error";
  if (!input.signedIn) return pageGroupForPath(path) ? `/login?next=${next}` : path;
  if (input.needsStepUp) return `/login?step=step_up&next=${next}`;
  if (!input.hasAccountProfile || !input.hasCurrentTerms) {
    return input.onboardingOpen || input.teamMember === true ? "/signup/finish" : "/paused";
  }
  const status = input.applicationStatus;
  // C2a: team first; the user's own application pages stay reachable by URL.
  if (input.teamMember === true) return "/dashboard";
  if (status === null) return input.onboardingOpen ? "/onboarding/start" : "/paused";
  if (EDITABLE.has(status)) return "/onboarding";
  if (status === "approved" && input.hasPartnerRole) return "/dashboard";
  return "/onboarding/status";
}
