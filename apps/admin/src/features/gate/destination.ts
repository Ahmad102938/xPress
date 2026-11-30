import type { StaffPermission } from "@acurexpress/core";
import type { StaffState } from "./state";

/**
 * Where a request goes for a given staff state (docs/specs/admin-foundation.md §9.3). Pure, so the
 * whole table is unit-tested. `page` is the page kind: the invitee page, or a staff page that needs
 * an optional permission.
 */
export type Destination =
  | { kind: "render" }
  | { kind: "redirect"; to: "/login" | "/welcome" | "/" | "/mfa-required" }
  | { kind: "sign_out" }
  | { kind: "no_access" }
  | { kind: "forbidden" };

export type PageKind = { page: "welcome" } | { page: "staff"; permission?: StaffPermission };

export function resolveAdminDestination(state: StaffState, target: PageKind): Destination {
  switch (state.state) {
    case "signed_out":
      return { kind: "redirect", to: "/login" };
    case "session_invalid":
      return { kind: "sign_out" };
    case "no_access":
      return { kind: "no_access" };
    case "invited":
      return target.page === "welcome" ? { kind: "render" } : { kind: "redirect", to: "/welcome" };
    case "mfa_required":
      return { kind: "redirect", to: "/mfa-required" };
    case "active":
      if (target.page === "welcome") return { kind: "redirect", to: "/" };
      if (target.permission && !state.permissions.includes(target.permission))
        return { kind: "forbidden" };
      return { kind: "render" };
  }
}
