import { completeStepUpServer } from "../admin";

/**
 * Service-role call B (docs/specs/partner-t2-shared-auth.md §7): after an email code was verified
 * for this user and session, the server attests the 90-day step-up. A user who could call
 * complete_step_up_server themselves could clear their own step-up without a code. Internal: not
 * exported from @acurexpress/db/auth. Never throws; the gate keeps showing step-up on failure.
 */
export async function attestEmailStepUp(userId: string, sessionId: string | null): Promise<void> {
  if (!sessionId) return;
  try {
    await completeStepUpServer(userId, sessionId);
  } catch {
    // The user can retry.
  }
}
