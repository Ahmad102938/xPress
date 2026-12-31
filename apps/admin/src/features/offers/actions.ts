"use server";

import { revalidatePath } from "next/cache";
import { getFlags } from "@acurexpress/core";
import type { Json } from "@acurexpress/db";
import { createClient } from "@acurexpress/db/server";
import { clinicList } from "@/features/clinics/data";
import { doctorList } from "@/features/doctors/data";
import { adminLog } from "@/lib/log";
import { offerFields, toOfferError, type OfferErrorKey, type OfferForm } from "./model";
import { buildTargets, type TargetOption } from "./targets";

/** OF1: offers for HCQ (offers.manage). Every rule, permission and audit entry is in the database. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Failed = { ok: false; error: OfferErrorKey; field?: keyof OfferForm };
type Version = { id: string; version: number };
const valid = (v: Version) => UUID.test(String(v?.id ?? "")) && Number.isInteger(v.version);
const bad: Failed = { ok: false, error: "unavailable" };

function done(error: { message: string } | null): Failed | null {
  const failed = error ? toOfferError(error.message) : null;
  adminLog("admin.action", { outcome: failed?.error ?? "ok" });
  if (failed) return { ok: false, ...failed };
  revalidatePath("/offers", "layout");
  return null;
}

export async function saveOffer(input: {
  id: string | null;
  version: number | null;
  form: OfferForm;
}): Promise<{ ok: true; id: string; version: number } | Failed> {
  if (input?.id != null && !valid({ id: input.id, version: input.version ?? NaN })) return bad;
  let parsed: ReturnType<typeof offerFields>;
  try {
    parsed = offerFields(input.form);
  } catch {
    return bad; // not the form this page sends
  }
  if (!parsed.ok) return { ok: false, error: "check_field", field: parsed.field };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_save_offer", {
    p_id: input.id as string,
    p_version: input.version as number,
    p_fields: parsed.fields as Json,
  });
  const failed = done(error);
  if (failed) return failed;
  const saved = (data ?? {}) as { id?: string; version?: number };
  return { ok: true, id: String(saved.id ?? ""), version: Number(saved.version) };
}

/** Clinics or doctors by name, when there are more than the picker lists. The database checks the permission. */
export async function findPartners(input: {
  kind: string;
  q: string;
}): Promise<TargetOption[] | null> {
  const q = String(input?.q ?? "").trim();
  if (q.length < 2 || q.length > 60) return null;
  if (input.kind === "clinics") {
    const rows = await clinicList(q);
    return "error" in rows ? null : buildTargets(rows, [], null).clinics;
  }
  if (input.kind !== "doctors") return null;
  const rows = await doctorList(q);
  return "error" in rows ? null : buildTargets([], rows, null).doctors;
}

export async function submitOffer(
  input: Version,
): Promise<{ ok: true; state: "active" | "waiting" } | Failed> {
  if (!valid(input)) return bad;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_submit_offer", {
    p_id: input.id,
    p_version: input.version,
  });
  const failed = done(error);
  if (failed) return failed;
  const state = (data as { state?: string } | null)?.state;
  return { ok: true, state: state === "active" ? "active" : "waiting" };
}

export async function decideOffer(
  input: Version & { decision: "approve" | "reject"; reason?: string },
): Promise<{ ok: true } | Failed> {
  const reason = String(input?.reason ?? "").trim();
  if (!valid(input) || !["approve", "reject"].includes(input.decision) || reason.length > 500)
    return bad;
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_decide_offer", {
    p_id: input.id,
    p_version: input.version,
    p_decision: input.decision,
    ...(input.decision === "reject" ? { p_reason: reason } : {}),
  });
  return done(error) ?? { ok: true };
}

const STATE_ACTIONS = ["withdraw", "pause", "resume", "end", "discard"] as const;
export type OfferStateAction = (typeof STATE_ACTIONS)[number];

export async function setOfferState(
  input: Version & { action: OfferStateAction },
): Promise<{ ok: true } | Failed> {
  if (!valid(input) || !STATE_ACTIONS.includes(input.action)) return bad;
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_offer_state", {
    p_id: input.id,
    p_version: input.version,
    p_action: input.action,
  });
  return done(error) ?? { ok: true };
}

export async function copyOffer(input: { id: string }): Promise<{ ok: true; id: string } | Failed> {
  if (!UUID.test(String(input?.id ?? ""))) return bad;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_copy_offer", { p_id: input.id });
  return done(error) ?? { ok: true, id: String((data as { id?: string } | null)?.id ?? "") };
}

/** Opening is refused while this app's own FLAG_OFFERS is off; closing always works. */
export async function setOffersOpen(input: { open: boolean }): Promise<{ ok: true } | Failed> {
  if (typeof input?.open !== "boolean") return bad;
  if (input.open && !getFlags().offers) return { ok: false, error: "flag_off" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_offers_open", { p_open: input.open });
  return done(error) ?? { ok: true };
}
