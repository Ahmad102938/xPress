import { NextResponse } from "next/server";
import { endLocalSession } from "@acurexpress/db/auth";

/**
 * Ends a session that is not (or no longer) a valid staff session, then goes to /login
 * (docs/specs/admin-foundation.md §9.3, session_invalid). Pages cannot change cookies themselves.
 */
export async function GET(request: Request) {
  await endLocalSession();
  return NextResponse.redirect(new URL("/login", request.url), 303);
}
