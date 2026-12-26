/**
 * BP0a B5 / TC-5 (docs/specs/booking-bp0a.md §6 B5): a write that lost a rare lock race (deadlock 40P01, lock wait
 * 55P03, statement timeout 57014) was rolled back whole, so it is safe to send once more after a short random pause.
 * Pure: the call and the pause are arguments, so tests run this exact code. Shared by web, partner and admin.
 */
export const BUSY_CODES: ReadonlySet<string> = new Set(["40P01", "55P03", "57014"]);

export type RpcResult = { data: unknown; error: { message?: string; code?: string } | null };

export const isBusy = (error: { code?: string } | null | undefined): boolean =>
  !!error && typeof error.code === "string" && BUSY_CODES.has(error.code);

export async function withOneRetry<R extends { error: { code?: string } | null }>(
  call: () => PromiseLike<R>,
  pause: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  random: () => number = Math.random,
): Promise<R> {
  const first = await call();
  if (!isBusy(first.error)) return first;
  await pause(100 + Math.floor(random() * 300));
  return call();
}
