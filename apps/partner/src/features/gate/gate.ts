import { cache } from "react";
import { getLocale } from "next-intl/server";
import { connection } from "next/server";
import {
  allowedGroupsFor,
  resolvePartnerDestination,
  type PartnerPageGroup,
} from "@acurexpress/core";
import type { User } from "@acurexpress/db";
import { hasSupabaseEnv } from "@acurexpress/db";
import { createClient } from "@acurexpress/db/server";
import { redirect } from "@/i18n/navigation";
import { toGateInput, type MyPartnerState } from "./state";
import { parseTeamState, type TeamState } from "./team";

/**
 * The partner gate (docs/specs/partner-t5-screens.md §4). Cached per request: a render or an action
 * makes at most one getUser() and one my_partner_state() call. touch_last_seen() runs here (pages
 * and actions), never in the proxy.
 */
export type PartnerGate =
  | { kind: "unavailable" }
  | { kind: "signed_out" }
  | { kind: "signed_in"; user: User; state: MyPartnerState; team: TeamState };

export const partnerGate = cache(async (): Promise<PartnerGate> => {
  if (!hasSupabaseEnv()) return { kind: "unavailable" };
  // Per request, never prerendered: the session check reads the clock (cacheComponents).
  await connection();
  const supabase = await createClient();
  // Two round trips instead of four: the session check and the two read-only gate reads run together
  // (auth.uid()-scoped, so a signed-out caller's results are discarded). The touch_last_seen write
  // waits for a confirmed session, so a revoked session can never stamp activity. my_partner_state
  // computes needs_step_up from the same inputs touch_last_seen uses, so it does not need the touch first.
  const [{ data, error }, { data: raw, error: stateError }, { data: rawTeam, error: teamError }] =
    await Promise.all([
      supabase.auth.getUser(),
      supabase.rpc("my_partner_state"),
      // C2a: clinic memberships and invitations, read beside the (pinned) partner state.
      supabase.rpc("my_team_state"),
    ]);
  if (error || !data.user) return { kind: "signed_out" };
  const touched = await supabase.rpc("touch_last_seen");
  if (touched.error || stateError || teamError) {
    console.error(
      `[partner] gate unavailable (${(stateError ?? touched.error ?? teamError)?.code ?? "unknown"})`,
    );
    return { kind: "unavailable" };
  }
  return {
    kind: "signed_in",
    user: data.user,
    state: (raw ?? {}) as MyPartnerState,
    team: parseTeamState(rawTeam),
  };
});

export function gateInput(gate: PartnerGate) {
  if (gate.kind === "unavailable")
    return { ...toGateInput(null), signedIn: true, unavailable: true };
  if (gate.kind === "signed_out") return { ...toGateInput(null), signedIn: false };
  return { ...toGateInput(gate.state), teamMember: gate.team.hasTeam };
}

/** Thrown when the gate cannot be read; the private error boundary shows a retry message. */
export class GateUnavailableError extends Error {
  constructor() {
    super("partner gate unavailable");
    this.name = "GateUnavailableError";
  }
}

/**
 * Guard for every private page: returns the gate when the page's group is allowed for this user,
 * otherwise redirects to the user's destination (with ?next= for signed-out users).
 */
export async function requirePartnerState(
  group: PartnerPageGroup,
  path: string,
): Promise<Extract<PartnerGate, { kind: "signed_in" }>> {
  const gate = await partnerGate();
  if (gate.kind === "unavailable") throw new GateUnavailableError();
  const input = gateInput(gate);
  if (gate.kind === "signed_in" && allowedGroupsFor(input).includes(group)) return gate;
  const locale = await getLocale();
  return redirect({ href: resolvePartnerDestination(input, path), locale });
}

/** Guard for every server action: never redirects, returns not_allowed instead. */
export async function requireActionState(
  groups: readonly PartnerPageGroup[],
): Promise<
  | { ok: true; gate: Extract<PartnerGate, { kind: "signed_in" }> }
  | { ok: false; error: "not_allowed" | "unavailable" }
> {
  const gate = await partnerGate();
  if (gate.kind === "unavailable") return { ok: false, error: "unavailable" };
  if (gate.kind !== "signed_in") return { ok: false, error: "not_allowed" };
  const allowed = allowedGroupsFor(gateInput(gate));
  return groups.some((group) => allowed.includes(group))
    ? { ok: true, gate }
    : { ok: false, error: "not_allowed" };
}
