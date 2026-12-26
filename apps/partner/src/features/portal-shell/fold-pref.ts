/**
 * Device-only fold choices for dashboard sections (not personal data), like the sidebar preference.
 * Cookie value: comma-separated `<section>:<o|c>` pairs, e.g. `setup:c,today:o`. Section ids are short
 * fixed strings from the code; anything else in the cookie is ignored.
 */
export const FOLD_COOKIE = "pp_fold";

const ID = /^[a-z][a-z0-9-]{0,31}$/;
const MAX_ENTRIES = 24;

export type FoldPrefs = Readonly<Record<string, boolean>>;

/** Parses the cookie into section id -> open. Bad entries are dropped. */
export function parseFoldPrefs(value: string | undefined): FoldPrefs {
  const out: Record<string, boolean> = {};
  if (!value) return out;
  for (const part of value.split(",").slice(0, MAX_ENTRIES)) {
    const [id, state] = part.split(":");
    if (id && ID.test(id) && (state === "o" || state === "c")) out[id] = state === "o";
  }
  return out;
}

/** The cookie value with one section's choice set (newest last, oldest dropped past the cap). */
export function writeFoldPref(prefs: FoldPrefs, id: string, open: boolean): string {
  if (!ID.test(id)) throw new Error("bad fold id");
  const entries = Object.entries(prefs).filter(([k]) => k !== id && ID.test(k));
  entries.push([id, open]);
  return entries
    .slice(-MAX_ENTRIES)
    .map(([k, v]) => `${k}:${v ? "o" : "c"}`)
    .join(",");
}

/** Open or closed for a section: the partner's saved choice, else the default. */
export function foldOpen(prefs: FoldPrefs, id: string, defaultOpen: boolean): boolean {
  return prefs[id] ?? defaultOpen;
}
