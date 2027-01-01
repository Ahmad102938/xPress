/**
 * Shared class strings for the admin console, so every page uses the same surfaces and controls.
 * Touch targets are at least 44px (min-h-11); focus is always visible.
 */
export const card = "rounded-2xl border border-line bg-panel shadow-[var(--shadow-panel)]";
export const focusRing =
  "focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none";
export const field =
  "mt-1.5 min-h-11 w-full rounded-lg border border-input bg-panel px-3 font-normal text-ink focus-visible:border-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue/30 focus-visible:outline-none";
export const fieldLabel = "flex flex-col text-sm font-semibold text-ink";
export const primaryButton = `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-blue px-4 font-semibold text-white hover:bg-deep-blue ${focusRing}`;
export const secondaryButton = `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line bg-panel px-4 font-semibold text-ink hover:bg-tint-blue-soft ${focusRing}`;
export const textLink = `inline-flex min-h-11 items-center gap-1 font-semibold text-brand-blue hover:underline underline-offset-4 ${focusRing} rounded-md`;
/** A name inside running text or a table cell that opens its record. */
export const nameLink = `font-semibold text-brand-blue hover:underline underline-offset-4 ${focusRing} rounded-sm`;
export const tableHead =
  "bg-tint-blue-soft text-xs font-semibold tracking-wide text-body uppercase";
