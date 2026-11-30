import {
  allowedGroupsFor,
  pageGroupForPath,
  resolvePartnerDestination,
  safePartnerReturnPath,
} from "@acurexpress/core";
import { gateInput, partnerGate } from "./gate";

/**
 * Where to send a user right after sign-in: the requested return path when the gate allows it,
 * otherwise their destination (docs/specs/partner-t5-screens.md §4). The Hindi prefix is kept.
 */
export async function postSignInPath(rawNext: string | null): Promise<string> {
  const next = safePartnerReturnPath(rawNext);
  const hindi = next === "/hi" || next.startsWith("/hi/");
  const bare = hindi ? next.slice(3) || "/" : next;
  const gate = await partnerGate();
  const input = gateInput(gate);
  const group = pageGroupForPath(bare.split("?")[0] ?? "/");
  let target =
    group && allowedGroupsFor(input).includes(group)
      ? bare
      : resolvePartnerDestination(input, bare);
  // Finish sign-up first, then continue where the user was going (keeps ?type= from the landing).
  if (target === "/signup/finish" && bare !== "/" && group !== "signup_finish") {
    target = `/signup/finish?next=${encodeURIComponent(bare)}`;
  }
  return hindi ? `/hi${target === "/" ? "" : target}` : target;
}
