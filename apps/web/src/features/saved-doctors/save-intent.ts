import { STORAGE_PREFIX } from "@/features/session/clear-client-state";

/**
 * DP4 §11.4: "save this doctor once I am signed in", kept in this tab only. Never in the address: a link must not be able
 * to save for someone. Used once, and only within 15 minutes.
 */
const KEY = `${STORAGE_PREFIX}save-doctor`;
const LIFE_MS = 15 * 60_000;

export function rememberSave(reference: string): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ reference, at: Date.now() }));
  } catch {
    // Storage is off: they press Save again after signing in.
  }
}

export function forgetSave(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was kept.
  }
}

/** True once when this doctor was waiting to be saved. Another doctor's or an old one is dropped. */
export function takeSave(reference: string): boolean {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return false;
    sessionStorage.removeItem(KEY);
    const { reference: kept, at } = JSON.parse(raw) as { reference?: unknown; at?: unknown };
    const age = typeof at === "number" ? Date.now() - at : -1;
    return kept === reference && age >= 0 && age < LIFE_MS;
  } catch {
    return false;
  }
}
