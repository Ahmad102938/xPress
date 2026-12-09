import type { WorkspaceType } from "./types";

/**
 * Documents per workspace type: the same lists as the landing page "What you will need"
 * (messages landing.need.*). Keys resolve under portal.documents.kinds.
 */
export const DOCUMENT_KINDS: Record<WorkspaceType, readonly string[]> = {
  shop: ["id_proof", "drug_licence", "shop_registration", "logo", "shop_photo"],
  clinic: ["id_proof", "clinic_registration", "logo"],
  doctor: ["id_proof", "medical_registration", "qualification_certificate", "logo"],
};
