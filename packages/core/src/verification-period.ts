/**
 * UI-R1 (docs/specs/partner-ui-r1-doctor-profile.md §9): how much of a doctor's A-CureXpress Verified period is
 * left, for the profile's verification cell. Pure: dates are IST calendar dates ("YYYY-MM-DD"), today included.
 * Display only; the database decides the verification state.
 */
export interface VerificationPeriod {
  /** Whole calendar months from today to the last valid day (0 in the final month). */
  monthsLeft: number;
  /** Days from today to the last valid day (0 on the last day); negative once it has passed. */
  daysLeft: number;
  /** Share of the period still left, 0 to 1 (1 when the start is unknown and it has not passed). */
  remaining: number;
  /** ok: more than 2 months left; soon: 2 months or less; expired: the last valid day has passed. */
  tone: "ok" | "soon" | "expired";
}

const DAY = 86_400_000;
const parse = (d: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};

export function verificationPeriod(
  validUntil: string,
  today: string,
  verifiedOn?: string | null,
): VerificationPeriod | null {
  const end = parse(validUntil);
  const now = parse(today);
  if (end === null || now === null) return null;
  const daysLeft = Math.round((end - now) / DAY);
  const a = new Date(now);
  const b = new Date(end);
  let monthsLeft =
    (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  if (b.getUTCDate() < a.getUTCDate()) monthsLeft -= 1;
  monthsLeft = Math.max(0, monthsLeft);
  const start = verifiedOn ? parse(verifiedOn) : null;
  const remaining =
    daysLeft < 0
      ? 0
      : start !== null && end > start
        ? Math.min(1, Math.max(0, (end - now) / (end - start)))
        : 1;
  // "Two months or less": the end falls on or before the same day two months from today.
  const twoMonths = Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 2, a.getUTCDate());
  const tone = daysLeft < 0 ? "expired" : end <= twoMonths ? "soon" : "ok";
  return { monthsLeft, daysLeft, remaining, tone };
}
