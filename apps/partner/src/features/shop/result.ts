import { isBusy, parsePartnerError, type PartnerErrorKey } from "@acurexpress/core";

/**
 * The result every P1 shop action returns (docs/specs/shop-partner-p1.md §14.4). `field` is the database
 * column of an invalid_field error (forms translate it to their own field); `steps` are the checklist
 * step keys of checklist_incomplete (from the error DETAIL). Never a value.
 */
export type ShopActionError = PartnerErrorKey | "invalid_field" | "not_allowed" | "unavailable";
export type ShopActionResult<T extends object = object> =
  ({ ok: true } & T) | { ok: false; error: ShopActionError; field?: string; steps?: string[] };

export function fromDbError(error: { message?: string; details?: string; code?: string } | null): {
  ok: false;
  error: ShopActionError;
  field?: string;
  steps?: string[];
} {
  // BP0a B5: a lost lock race (deadlock, lock wait, timeout) was rolled back; the caller may try again.
  if (isBusy(error)) return { ok: false, error: "busy" };
  const parsed = parsePartnerError(error?.message);
  if (parsed.key === "invalid_field")
    return { ok: false, error: "invalid_field", field: parsed.field };
  if (parsed.key === "unknown") return { ok: false, error: "unavailable" };
  if (parsed.key === "checklist_incomplete") {
    const steps = (error?.details ?? "").split(",").filter((s) => /^[a-z_]+$/.test(s));
    return { ok: false, error: "checklist_incomplete", steps };
  }
  return { ok: false, error: parsed.key };
}
