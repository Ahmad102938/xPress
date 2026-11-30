"use server";

import {
  LEGAL_VERSIONS,
  PARTNER_SECTIONS,
  PARTNER_TYPES,
  addressSectionSchema,
  businessSectionSchema,
  contactSectionSchema,
  gstinSchema,
  panSchema,
  parsePartnerError,
  typeDetailsSchemas,
  type PartnerSectionKey,
  type PartnerType,
} from "@acurexpress/core";
import type { Database } from "@acurexpress/db";
import { createClient } from "@acurexpress/db/server";
import { requireActionState } from "@/features/gate/gate";
import { partnerLog } from "@/lib/log";

/**
 * Onboarding server actions (docs/specs/partner-t5-screens.md §7). Each re-checks the gate
 * (requireActionState), validates with the core zod schemas, then calls the database, which stays
 * authoritative. Values are never echoed back or logged.
 */

export type OnboardingError =
  ReturnType<typeof parsePartnerError>["key"] | "not_allowed" | "unavailable";
export type OnboardingResult =
  { ok: true } | { ok: false; error: OnboardingError; field?: string; issue?: string };

function dbError(message: string | undefined): OnboardingResult {
  const parsed = parsePartnerError(message);
  if (parsed.key === "invalid_field")
    return { ok: false, error: "invalid_field", field: parsed.field };
  return { ok: false, error: parsed.key === "unknown" ? "unavailable" : parsed.key };
}

export async function createApplication(input: { type: string }): Promise<OnboardingResult> {
  if (!(PARTNER_TYPES as readonly string[]).includes(input.type))
    return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["onboarding_start"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_partner_application", {
    p_type: input.type as PartnerType,
  });
  if (error) {
    const result = dbError(error.message);
    partnerLog("partner.create", { outcome: result.ok ? "ok" : result.error });
    return result;
  }
  partnerLog("partner.create", { outcome: "ok" });
  return { ok: true };
}

/** Columns each section may write (the 17 applicant columns, split by section). */
type SectionValues = Record<string, unknown>;

function validateSection(
  section: PartnerSectionKey,
  type: PartnerType,
  values: SectionValues,
): { ok: true; data: SectionValues } | { ok: false; field: string; issue: string } {
  const fail = (issues: { path: PropertyKey[]; message: string }[]) => ({
    ok: false as const,
    field: String(issues[0]?.path[0] ?? section),
    issue: issues[0]?.message ?? "invalid_input",
  });
  switch (section) {
    case "business": {
      const r = businessSectionSchema.safeParse(values);
      return r.success
        ? { ok: true, data: { ...r.data, website: r.data.website || null } }
        : fail(r.error.issues);
    }
    case "contact": {
      const r = contactSectionSchema.safeParse(values);
      return r.success ? { ok: true, data: r.data } : fail(r.error.issues);
    }
    case "address": {
      const r = addressSectionSchema.safeParse(values);
      return r.success ? { ok: true, data: r.data } : fail(r.error.issues);
    }
    case "pan": {
      const r = panSchema.safeParse(values.pan);
      return r.success
        ? { ok: true, data: { pan: r.data } }
        : { ok: false, field: "pan", issue: "invalid_pan" };
    }
    case "gstin": {
      if (values.gstin === null || values.gstin === "") return { ok: true, data: { gstin: null } };
      const r = gstinSchema.safeParse(values.gstin);
      return r.success
        ? { ok: true, data: { gstin: r.data } }
        : { ok: false, field: "gstin", issue: r.error.issues[0]?.message ?? "invalid_gstin" };
    }
    case "type_details": {
      const details = (values.type_details ?? {}) as Record<string, unknown>;
      // Drafts may be partial: validate only the keys present.
      const schema = typeDetailsSchemas[type].partial();
      const r = schema.safeParse(details);
      if (!r.success) return fail(r.error.issues);
      const caps = Array.isArray(values.requested_capabilities)
        ? values.requested_capabilities
        : [];
      return {
        ok: true,
        data: {
          type_details: r.data,
          ...(type === "shop"
            ? { requested_capabilities: caps.filter((c) => c === "online_medicine_orders") }
            : {}),
        },
      };
    }
  }
}

/**
 * Saves one section with `RETURNING id` (T3-C2): no row returned means the application is no longer
 * editable (submitted meanwhile, or not the caller's), reported as not_editable.
 */
export async function saveSection(input: {
  applicationId: string;
  partnerType: PartnerType;
  section: PartnerSectionKey;
  values: SectionValues;
}): Promise<OnboardingResult> {
  if (!(input.section in PARTNER_SECTIONS)) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["onboarding_edit"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const checked = validateSection(input.section, input.partnerType, input.values);
  if (!checked.ok)
    return { ok: false, error: "invalid_field", field: checked.field, issue: checked.issue };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("partner_applications")
    .update(checked.data as Database["public"]["Tables"]["partner_applications"]["Update"])
    .eq("id", input.applicationId)
    .select("id");
  if (error) {
    const result = dbError(error.message);
    partnerLog("partner.save", { outcome: result.ok ? "ok" : result.error });
    return result;
  }
  if (!data || data.length === 0) {
    partnerLog("partner.save", { outcome: "not_editable" });
    return { ok: false, error: "not_editable" };
  }
  partnerLog("partner.save", { outcome: "ok" });
  return { ok: true };
}

export async function withdrawApplication(input: {
  applicationId: string;
}): Promise<OnboardingResult> {
  const allowed = await requireActionState(["onboarding_edit"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_partner_application", {
    p_id: input.applicationId,
  });
  const result: OnboardingResult = error ? dbError(error.message) : { ok: true };
  partnerLog("partner.withdraw", { outcome: result.ok ? "ok" : result.error });
  return result;
}

/**
 * Submit (docs/specs/partner-t5-screens.md §9): the consent versions sent are the ones displayed
 * (LEGAL_VERSIONS); the database records both consents, checks recent sign-in and completeness,
 * and is idempotent. `missing` carries the incomplete keys (sections, doc:<type>, replace:<type>,
 * pending_uploads) for links on the page.
 */
export async function submitApplication(input: {
  applicationId: string;
  agreementVersion: string;
  listingVersion: string;
}): Promise<OnboardingResult | { ok: false; error: "incomplete"; missing: string[] }> {
  const allowed = await requireActionState(["onboarding_edit"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  if (
    input.agreementVersion !== LEGAL_VERSIONS.partner_agreement ||
    input.listingVersion !== LEGAL_VERSIONS.partner_listing
  ) {
    return { ok: false, error: "consent_version_mismatch" };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_partner_application", {
    p_id: input.applicationId,
    p_agreement_version: input.agreementVersion,
    p_listing_version: input.listingVersion,
  });
  if (error) {
    if (error.message === "incomplete") {
      let missing: string[] = [];
      try {
        const parsed: unknown = JSON.parse(error.details ?? "[]");
        if (Array.isArray(parsed))
          missing = parsed.filter((x): x is string => typeof x === "string");
      } catch {
        missing = [];
      }
      partnerLog("partner.submit", { outcome: "incomplete" });
      return { ok: false, error: "incomplete", missing };
    }
    const result = dbError(error.message);
    partnerLog("partner.submit", { outcome: result.ok ? "ok" : result.error });
    return result;
  }
  partnerLog("partner.submit", { outcome: "ok" });
  return { ok: true };
}
