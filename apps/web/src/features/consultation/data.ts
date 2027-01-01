import type { ConsultationState, ConsultationSummary } from "@acurexpress/api-contract";
import type { createClient } from "@acurexpress/db/server";
import { parseConsultationList, parseConsultationState } from "@acurexpress/video/server";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

/** VID1: the patient's own online consultations (last 30 days and ahead); null when they could not be read. */
export async function loadConsultations(
  supabase: ServerClient,
): Promise<ConsultationSummary[] | null> {
  const { data, error } = await supabase.rpc("my_consultations");
  return error ? null : parseConsultationList(data);
}

/** One consultation. Someone else's and a missing one are the same "not_found". */
export async function loadConsultation(
  supabase: ServerClient,
  id: string,
): Promise<ConsultationState | "not_found" | null> {
  const { data, error } = await supabase.rpc("consultation_state", {
    p_id: id,
    p_side: "patient",
  });
  if (error) return error.message === "not_found" ? "not_found" : null;
  return parseConsultationState(data);
}
