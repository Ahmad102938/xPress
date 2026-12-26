import { forbidden, redirect } from "next/navigation";
import { connection } from "next/server";
import type { StaffPermission } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { adminLog } from "@/lib/log";
import { resolveAdminDestination, type PageKind } from "./destination";
import { parseStaffState, type ActiveStaff, type StaffState } from "./state";

/**
 * The server gate for every staff page (docs/specs/admin-foundation.md §9.3): getUser() on the
 * server, then my_staff_state(), then the pure destination table. The database functions check
 * again on every read and write; this only decides what to render.
 */
export async function loadStaffState(): Promise<StaffState> {
  await connection();
  const supabase = await createClient();
  // The session check and my_staff_state run together (one round trip). The RPC is auth.uid()-scoped:
  // for a signed-out caller its result is discarded.
  const [{ data: user }, { data, error }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.rpc("my_staff_state"),
  ]);
  if (!user.user) return { state: "signed_out" };
  if (error) throw new Error("gate_unavailable");
  return parseStaffState(data);
}

async function gate(target: PageKind): Promise<StaffState> {
  const state = await loadStaffState();
  const destination = resolveAdminDestination(state, target);
  if (destination.kind !== "render")
    adminLog("admin.gate", {
      outcome: destination.kind === "forbidden" ? "forbidden" : state.state,
    });
  switch (destination.kind) {
    case "render":
      return state;
    case "redirect":
      redirect(destination.to);
    case "sign_out":
      redirect("/auth/end");
    case "no_access":
    case "forbidden":
      forbidden();
  }
}

/** A staff page: active staff only, plus the page's permission when given. */
export async function requireStaff(permission?: StaffPermission): Promise<ActiveStaff> {
  const state = await gate(permission ? { page: "staff", permission } : { page: "staff" });
  if (state.state !== "active") forbidden();
  return state;
}

/** The invitee page (/welcome). */
export async function requireInvited(): Promise<void> {
  await gate({ page: "welcome" });
}
