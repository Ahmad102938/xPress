import { connection } from "next/server";

/**
 * L1 directory section (docs/specs/listing-l1-public-directory.md §6.2, §8): rendered per request, like
 * the signed-in pages (signed-in-home.md R2): `instant = false` lets the segment block and
 * `connection()` opts out of the static shell, so the proxy's per-request CSP nonce (needed for the
 * Google Maps script) reaches every script. Data stays cached for 60 seconds (features/directory/server.ts).
 */
export const instant = false;

export default async function DirectoryLayout({ children }: { children: React.ReactNode }) {
  await connection();
  return children;
}
