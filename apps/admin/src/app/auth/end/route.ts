import { NextResponse } from "next/server";
import { endLocalSession } from "@acurexpress/db/auth";
import { loadStaffState } from "@/features/gate/require-staff";
import { adminLog } from "@/lib/log";

/**
 * Ends a session that is not (or no longer) a valid staff session, then goes to /login
 * (docs/specs/admin-foundation.md §9.3, session_invalid). Pages cannot change cookies themselves, so
 * the gate redirects here.
 *
 * Security pass 2026-12-25: this is a GET reachable by a plain link, so it must never end a session
 * the database still accepts (another site could otherwise sign staff out at will). It asks the
 * database again and only ends a session that is really invalid, or clears leftover cookies of a
 * signed-out one. A valid session goes back to the console, where the normal gate takes over. If the
 * check can't run, nothing is ended: the console's own error page handles it.
 */
export async function GET(request: Request) {
  const to = (path: string) => NextResponse.redirect(new URL(path, request.url), 303);
  let state: string;
  try {
    state = (await loadStaffState()).state;
  } catch {
    return to("/");
  }
  if (state !== "session_invalid" && state !== "signed_out") {
    adminLog("admin.gate", { outcome: "end_refused" });
    return to("/");
  }
  await endLocalSession();
  return to("/login");
}
