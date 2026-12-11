"use server";

import { detectFileType, partnerTypeFromSlug } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import {
  PARTNER_DOCUMENTS_BUCKET,
  createSignedFileUrl,
  readFileHead,
} from "@acurexpress/db/storage";
import { adminLog } from "@/lib/log";
import { LIMITS, toReviewError, type ReviewErrorKey } from "./errors";
import { QUEUE_PAGE_SIZE, parseSearch, parseView, type QueueRow } from "./data";
import type { ReviewItem } from "./checklist";

/**
 * A2 review server actions (docs/specs/admin-a2-review-queues.md §9.4). Same pattern as A1's staff
 * actions: no separate app-side staff check, because every database function checks the staff
 * session and the per-type permission itself. Each action validates its input, calls one function
 * with the signed-in staff member's own session client, and logs one outcome. Inputs and outputs
 * (PAN, GSTIN, note text, paths) are never logged.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DECISIONS = ["under_review", "needs_changes", "approved", "rejected"] as const;
type Decision = (typeof DECISIONS)[number];

type Fail = { ok: false; error: ReviewErrorKey };

function fail(error: ReviewErrorKey): Fail {
  adminLog("admin.action", { outcome: error });
  return { ok: false, error };
}

function okLog(): void {
  adminLog("admin.action", { outcome: "ok" });
}

export async function loadQueuePage(input: {
  slug: string;
  view: string;
  q?: string;
  afterAt: string;
  afterId: string;
}): Promise<{ ok: true; rows: QueueRow[]; hasMore: boolean } | Fail> {
  const type = partnerTypeFromSlug(String(input.slug ?? ""));
  const search = parseSearch(input.q);
  if (
    !type ||
    search.tooShort ||
    !UUID.test(String(input.afterId ?? "")) ||
    Number.isNaN(Date.parse(String(input.afterAt ?? "")))
  ) {
    return fail("invalid_input");
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_partner_queue", {
    p_type: type,
    p_view: parseView(input.view),
    p_limit: QUEUE_PAGE_SIZE + 1,
    p_after_at: input.afterAt,
    p_after_id: input.afterId,
    ...(search.q ? { p_search: search.q } : {}),
  });
  if (error) return fail(toReviewError(error));
  const rows = data ?? [];
  return { ok: true, rows: rows.slice(0, QUEUE_PAGE_SIZE), hasMore: rows.length > QUEUE_PAGE_SIZE };
}

/**
 * Download (§8.7, §9.4): the audited open, then the first 16 bytes compared with the declared type,
 * then a 60 s download link. Only the download link reaches the browser.
 */
export async function openDocument(input: {
  documentId: string;
}): Promise<{ ok: true; url: string } | Fail> {
  const documentId = String(input.documentId ?? "");
  if (!UUID.test(documentId)) return fail("invalid_input");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_open_partner_document", { p_id: documentId });
  if (error) return fail(toReviewError(error));
  const doc = data?.[0];
  if (!doc) return fail("file_unavailable");
  const head = await readFileHead(supabase, PARTNER_DOCUMENTS_BUCKET, doc.storage_path);
  if (!head) return fail("file_unavailable");
  if (detectFileType(head) !== doc.declared_mime) return fail("type_mismatch");
  const url = await createSignedFileUrl(supabase, PARTNER_DOCUMENTS_BUCKET, doc.storage_path, {
    download: true,
  });
  if (!url) return fail("file_unavailable");
  okLog();
  return { ok: true, url };
}

/** Reveal (§8.6, TD5): the values go back to the client component and nowhere else. */
export async function revealTaxIds(input: {
  applicationId: string;
}): Promise<{ ok: true; pan: string | null; gstin: string | null } | Fail> {
  const applicationId = String(input.applicationId ?? "");
  if (!UUID.test(applicationId)) return fail("invalid_input");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_reveal_partner_tax_ids", {
    p_id: applicationId,
  });
  if (error) return fail(toReviewError(error));
  const row = data?.[0];
  okLog();
  return { ok: true, pan: row?.pan ?? null, gstin: row?.gstin ?? null };
}

export async function addNote(input: {
  applicationId: string;
  body: string;
}): Promise<{ ok: true; id: string } | Fail> {
  const applicationId = String(input.applicationId ?? "");
  const body = String(input.body ?? "").trim();
  if (!UUID.test(applicationId) || body.length < 1 || body.length > LIMITS.internalNote)
    return fail("invalid_input");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_add_partner_note", {
    p_id: applicationId,
    p_body: body,
  });
  if (error) return fail(toReviewError(error));
  okLog();
  return { ok: true, id: String(data) };
}

export async function decide(input: {
  applicationId: string;
  decision: string;
  reason?: string;
  items?: ReviewItem[];
  internalNote?: string;
}): Promise<{ ok: true; status: Decision } | Fail> {
  const applicationId = String(input.applicationId ?? "");
  const decision = String(input.decision ?? "") as Decision;
  const reason = String(input.reason ?? "").trim();
  const internalNote = String(input.internalNote ?? "").trim();
  const items = Array.isArray(input.items) ? input.items : [];
  if (
    !UUID.test(applicationId) ||
    !DECISIONS.includes(decision) ||
    reason.length > LIMITS.reason ||
    internalNote.length > LIMITS.internalNote ||
    items.length > 30 ||
    items.some(
      (item) =>
        (item?.target_type !== "section" && item?.target_type !== "document") ||
        typeof item.target_key !== "string" ||
        typeof item.partner_note !== "string" ||
        item.partner_note.trim().length < 1 ||
        item.partner_note.trim().length > LIMITS.itemNote,
    )
  ) {
    return fail("invalid_input");
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_partner_application", {
    p_id: applicationId,
    p_decision: decision,
    p_reason: reason,
    p_items: items.map((item) => ({ ...item, partner_note: item.partner_note.trim() })),
    p_internal_note: internalNote || undefined,
  });
  if (error) return fail(toReviewError(error));
  okLog();
  return { ok: true, status: decision };
}

/** P3 §3.2: mark one live uploaded document verified (the database checks permission and state). */
export async function verifyDocument(input: { documentId: string }): Promise<{ ok: true } | Fail> {
  const documentId = String(input.documentId ?? "");
  if (!UUID.test(documentId)) return fail("invalid_input");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_verify_partner_document", { p_id: documentId });
  if (error) return fail(toReviewError(error));
  okLog();
  return { ok: true };
}

/**
 * P3 §3.2 (V1, V5): reject one or more documents, each with a note for the partner. The database
 * sends the application back at once (needs_changes) with one review item per document.
 */
export async function rejectDocuments(input: {
  applicationId: string;
  items: { documentId: string; note: string }[];
}): Promise<{ ok: true } | Fail> {
  const applicationId = String(input.applicationId ?? "");
  const items = Array.isArray(input.items) ? input.items : [];
  const ids = new Set(items.map((item) => item?.documentId));
  if (
    !UUID.test(applicationId) ||
    items.length < 1 ||
    items.length > 30 ||
    ids.size !== items.length ||
    items.some(
      (item) =>
        typeof item?.documentId !== "string" ||
        !UUID.test(item.documentId) ||
        typeof item.note !== "string" ||
        item.note.trim().length < 1 ||
        item.note.trim().length > LIMITS.itemNote,
    )
  ) {
    return fail("invalid_input");
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_reject_partner_documents", {
    p_application: applicationId,
    p_items: items.map((item) => ({
      document_id: item.documentId,
      partner_note: item.note.trim(),
    })),
  });
  if (error) return fail(toReviewError(error));
  okLog();
  return { ok: true };
}

/** L2 §3.2: confirm (and possibly move) a shop or clinic map pin during review. Coordinates never logged. */
export async function confirmApplicationLocation(input: {
  applicationId: string;
  lat: number;
  lng: number;
}): Promise<{ ok: true } | Fail> {
  const applicationId = String(input.applicationId ?? "");
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (
    !UUID.test(applicationId) ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < 6 ||
    lat > 37.6 ||
    lng < 68 ||
    lng > 97.5
  )
    return fail("invalid_input");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_confirm_application_location", {
    p_application: applicationId,
    p_lat: lat,
    p_lng: lng,
  });
  if (error) return fail(toReviewError(error));
  okLog();
  return { ok: true };
}
