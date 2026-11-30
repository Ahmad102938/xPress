import { connection } from "next/server";

/**
 * Staff area. No auth decision here: every page calls requireStaff() (docs/specs/admin-foundation.md
 * §9.3) before rendering, so a missing permission returns 403 before any streaming.
 */
export const instant = false;

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  await connection();
  return children;
}
