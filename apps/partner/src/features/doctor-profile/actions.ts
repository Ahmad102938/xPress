"use server";

import { revalidatePath } from "next/cache";
import { doctorProfileInput } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { requireActionState } from "@/features/gate/gate";
import { fromDbError, type ShopActionResult } from "@/features/shop/result";
import { partnerLog } from "@/lib/log";

/** C3a (docs/specs/doctor-c3a-record-and-profile.md §5): the doctor saves biography, languages, experience; DP1: conditions and work history. */
export async function saveDoctorProfile(input: unknown): Promise<ShopActionResult> {
  const parsed = doctorProfileInput.safeParse(input);
  if (!parsed.success) {
    partnerLog("partner.doctor_profile", { outcome: "invalid_input" });
    return { ok: false, error: "invalid_input" };
  }
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ error: { message?: string; details?: string } | null }>
  )("save_doctor_profile", {
    p_workspace: v.workspaceId,
    p_fields: {
      biography: v.biography,
      languages: v.languages,
      years_experience: v.yearsExperience,
      conditions: v.conditions,
      experience: v.experience.map((e) => ({
        role: e.role,
        place: e.place,
        start_year: e.startYear,
        end_year: e.endYear,
      })),
    },
  });
  if (error) {
    const result = fromDbError(error);
    partnerLog("partner.doctor_profile", { outcome: result.error });
    return result;
  }
  partnerLog("partner.doctor_profile", { outcome: "ok" });
  revalidatePath("/[locale]/w/[workspaceId]", "layout");
  return { ok: true };
}
