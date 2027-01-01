import type { ConsultationState, ConsultationSummary } from "@acurexpress/api-contract";
import { createClient } from "@acurexpress/db/server";
import { parseConsultationList, parseConsultationState } from "@acurexpress/video/server";

/** VID1: a doctor workspace's online consultations; null when they could not be read. */
export async function loadWorkspaceConsultations(
  workspaceId: string,
): Promise<ConsultationSummary[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_workspace_consultations", {
    p_workspace: workspaceId,
  });
  return error ? null : parseConsultationList(data);
}

/** One consultation of this doctor. Another doctor's and a missing one are the same "not_found". */
export async function loadDoctorConsultation(
  id: string,
): Promise<ConsultationState | "not_found" | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("consultation_state", { p_id: id, p_side: "doctor" });
  if (error) return error.message === "not_found" ? "not_found" : null;
  return parseConsultationState(data);
}
