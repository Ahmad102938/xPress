/** A red count badge never grows past three characters: above 99 it reads "99+" (screen readers get the exact count). */
export function badgeText(count: number): string {
  return count > 99 ? "99+" : String(count);
}
