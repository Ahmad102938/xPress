"use server";

import {
  MAX_DOCUMENT_BYTES,
  PARTNER_DOC_TYPES,
  detectFileType,
  parsePartnerError,
  type DocumentMime,
} from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import {
  PARTNER_DOCUMENTS_BUCKET,
  createPartnerUploadUrl,
  createSignedFileUrl,
  readFileHead,
} from "@acurexpress/db/storage";
import { requireActionState } from "@/features/gate/gate";
import { partnerLog } from "@/lib/log";

/**
 * Document actions (docs/specs/partner-t5-screens.md §8). No file bytes pass through here: the
 * browser uploads straight to Storage with the signed link. The 16-byte type check is UX feedback
 * only; the database checks the stored object's declared type and size, and the admin review gate
 * needs a trusted verifier (docs/specs/partner-t4-documents.md §5.9).
 */

export type DocumentError =
  ReturnType<typeof parsePartnerError>["key"] | "not_allowed" | "unavailable";
type Fail = { ok: false; error: DocumentError };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MIMES: readonly string[] = ["application/pdf", "image/jpeg", "image/png"];
const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

interface StartInput {
  applicationId: string;
  docType: string;
  mime: string;
  size: number;
}

function validStart(input: StartInput): boolean {
  return (
    isUuid(input.applicationId) &&
    input.docType in PARTNER_DOC_TYPES &&
    MIMES.includes(input.mime) &&
    Number.isInteger(input.size) &&
    input.size >= 1 &&
    input.size <= MAX_DOCUMENT_BYTES
  );
}

function dbFail(message: string | undefined): Fail {
  const key = parsePartnerError(message).key;
  return { ok: false, error: key === "unknown" || key === "invalid_field" ? "unavailable" : key };
}

export async function startUpload(
  input: StartInput,
): Promise<
  { ok: true; documentId: string; path: string; token: string; expiresAt: string } | Fail
> {
  if (!validStart(input)) return { ok: false, error: "invalid_file" };
  const allowed = await requireActionState(["onboarding_edit"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_partner_document", {
    p_application: input.applicationId,
    p_doc_type: input.docType,
    p_mime: input.mime,
    p_size: input.size,
  });
  if (error || !data) {
    const result = dbFail(error?.message);
    partnerLog("partner.upload_start", { outcome: result.error });
    return result;
  }
  const started = data as { id: string; storage_path: string; pending_expires_at: string };
  const link = await createPartnerUploadUrl(supabase, started.storage_path);
  if (!link) {
    partnerLog("partner.upload_start", { outcome: "unavailable" });
    return { ok: false, error: "unavailable" };
  }
  partnerLog("partner.upload_start", { outcome: "ok" });
  return {
    ok: true,
    documentId: started.id,
    path: started.storage_path,
    token: link.token,
    expiresAt: started.pending_expires_at,
  };
}

export async function finalizeUpload(input: { documentId: string }): Promise<{ ok: true } | Fail> {
  if (!isUuid(input.documentId)) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["onboarding_edit"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { data: doc } = await supabase
    .from("partner_documents")
    .select("storage_path, declared_mime")
    .eq("id", input.documentId)
    .maybeSingle();
  if (!doc) return { ok: false, error: "not_found" };

  // UX check only: the first bytes must look like the declared type.
  const head = await readFileHead(supabase, PARTNER_DOCUMENTS_BUCKET, doc.storage_path, 16);
  if (!head || detectFileType(head) !== (doc.declared_mime as DocumentMime)) {
    await supabase.rpc("discard_partner_document", {
      p_id: input.documentId,
      p_reason: "check_failed",
    });
    partnerLog("partner.upload_finalize", { outcome: "check_failed" });
    return { ok: false, error: "invalid_file" };
  }
  const { error } = await supabase.rpc("finalize_partner_document", { p_id: input.documentId });
  if (error) {
    const result = dbFail(error.message);
    partnerLog("partner.upload_finalize", { outcome: result.error });
    return result;
  }
  partnerLog("partner.upload_finalize", { outcome: "ok" });
  return { ok: true };
}

export async function discardDocument(input: { documentId: string }): Promise<{ ok: true } | Fail> {
  if (!isUuid(input.documentId)) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["onboarding_edit"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("discard_partner_document", {
    p_id: input.documentId,
    p_reason: "user",
  });
  if (error) {
    const result = dbFail(error.message);
    partnerLog("partner.upload_discard", { outcome: result.error });
    return result;
  }
  partnerLog("partner.upload_discard", { outcome: "ok" });
  return { ok: true };
}

/** A 60 s preview link, made when the user clicks (R19). Owner-only by storage RLS. */
export async function previewDocument(input: {
  documentId: string;
}): Promise<{ ok: true; url: string } | Fail> {
  if (!isUuid(input.documentId)) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["onboarding_edit", "onboarding_status", "dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { data: doc } = await supabase
    .from("partner_documents")
    .select("storage_path")
    .eq("id", input.documentId)
    .maybeSingle();
  if (!doc) return { ok: false, error: "not_found" };
  const url = await createSignedFileUrl(supabase, PARTNER_DOCUMENTS_BUCKET, doc.storage_path);
  return url ? { ok: true, url } : { ok: false, error: "unavailable" };
}
