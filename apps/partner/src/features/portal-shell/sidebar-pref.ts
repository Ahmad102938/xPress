/** Device-only UI preference for the portal sidebar (not personal data). */
export const SIDEBAR_COOKIE = "pp_sidebar";

export type SidebarPref = "auto" | "expanded" | "collapsed";

export function parseSidebarPref(value: string | undefined): SidebarPref {
  return value === "expanded" || value === "collapsed" ? value : "auto";
}
