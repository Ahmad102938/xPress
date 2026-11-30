import {
  PARTNER_APPLICATION_SELECT,
  PARTNER_SECTION_KEYS,
  type PartnerSectionKey,
} from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import type { ApplicationView, SectionNotes } from "./components/registration-form";

/**
 * Loads the caller's application (explicit columns: pan and gstin are never selectable) and the
 * latest round's review items (docs/specs/partner-t5-screens.md §7).
 */
export async function loadApplication(applicationId: string) {
  const supabase = await createClient();
  const { data: app } = await supabase
    .from("partner_applications")
    .select(PARTNER_APPLICATION_SELECT)
    .eq("id", applicationId)
    .maybeSingle();
  if (!app) return null;
  const { data: items } = await supabase
    .from("partner_review_items")
    .select("target_type, target_key, partner_note, review_round")
    .eq("application_id", applicationId)
    .eq("review_round", app.review_round);
  const sectionNotes: SectionNotes = {};
  const documentNotes: Record<string, string> = {};
  for (const item of app.status === "needs_changes" ? (items ?? []) : []) {
    if (
      item.target_type === "section" &&
      (PARTNER_SECTION_KEYS as string[]).includes(item.target_key)
    ) {
      sectionNotes[item.target_key as PartnerSectionKey] = item.partner_note;
    } else if (item.target_type === "document") {
      documentNotes[item.target_key] = item.partner_note;
    }
  }
  return {
    app,
    view: {
      ...app,
      type_details: (app.type_details ?? {}) as Record<string, unknown>,
    } as ApplicationView,
    sectionNotes,
    documentNotes,
  };
}
