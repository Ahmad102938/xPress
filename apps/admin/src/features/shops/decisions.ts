import type { EffectiveState } from "./schema";

/**
 * Which staff actions the decision panel offers for a shop record (docs/specs/shop-partner-p1.md §7.1,
 * §8.6). This only mirrors the database so the panel does not offer a button the database would
 * refuse; admin_decide_shop_profile and admin_record_shop_reverification enforce every rule again.
 */
export const PROFILE_DECISIONS = [
  "approve",
  "request_changes",
  "pause",
  "resume",
  "reverify",
] as const;
export type ProfileDecision = (typeof PROFILE_DECISIONS)[number];

export function profileDecisionsFor(state: EffectiveState): ProfileDecision[] {
  switch (state) {
    case "in_review":
      return ["approve", "request_changes", "pause"];
    case "draft":
    case "changes_requested":
      return ["pause"];
    case "approved":
      return ["reverify", "pause"];
    case "paused":
      return ["resume"];
    case "suspended":
      return [];
  }
}

/**
 * P2 (docs/specs/shop-partner-p2-staff-alerts-escalation.md §3): escalation actions on top of the P1 ones.
 * Ordinary reviewers may escalate an item that is not escalated; senior reviewers decide escalated items or
 * send them back and never escalate. Pause and resume are not review decisions. The database enforces all
 * of this again (escalated_senior_only, already_escalated, no_senior_available).
 */
export type EscalationAction = "escalate" | "send_back";

export function escalationActionFor(escalated: boolean, senior: boolean): EscalationAction | null {
  if (escalated) return senior ? "send_back" : null;
  return senior ? null : "escalate";
}

/** Whether a review decision (approve, request changes, approve/reject a change) is offered. */
export function mayDecide(escalated: boolean, senior: boolean): boolean {
  return !escalated || senior;
}

/** P1 profile actions, minus approve and request changes while escalated for a non-senior. */
export function profileDecisionsWithEscalation(
  state: EffectiveState,
  escalated: boolean,
  senior: boolean,
): ProfileDecision[] {
  const all = profileDecisionsFor(state);
  return mayDecide(escalated, senior)
    ? all
    : all.filter((d) => d !== "approve" && d !== "request_changes");
}

/** Approve takes an optional reason; every other action needs one (staff_reason_ok). */
export function reasonRequired(
  decision: ProfileDecision | "approve_change" | "reject_change",
): boolean {
  return decision !== "approve" && decision !== "approve_change";
}

/** Reason length rule: optional reasons may be empty; any reason given is min..500 after trimming. */
export function reasonOk(reason: string, required: boolean, minChars: number): boolean {
  const length = reason.trim().length;
  if (length === 0) return !required;
  return length >= (required ? minChars : 1) && length <= 500;
}
