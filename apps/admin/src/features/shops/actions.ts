"use server";

import { detectFileType } from "@acurexpress/core";
import type { Json } from "@acurexpress/db";
import { createClient } from "@acurexpress/db/server";
import {
  PARTNER_DOCUMENTS_BUCKET,
  createSignedFileUrl,
  readFileHead,
} from "@acurexpress/db/storage";
import { adminLog } from "@/lib/log";
import {
  HISTORY_PAGE_SIZE,
  SHOP_PAGE_SIZE,
  parseChangeKind,
  parseChangeStatus,
  parseShopSearch,
  parseShopView,
} from "./data";
import { PROFILE_DECISIONS, type ProfileDecision } from "./decisions";
import { SHOP_LIMITS, toShopError, type ShopErrorKey } from "./errors";
import {
  parseChangeListPage,
  parseCursor,
  parseHistoryPage,
  parseShopListPage,
  parseTimeCursor,
  type ChangeListPage,
  type HistoryPage,
  type ShopListPage,
} from "./schema";

/**
 * P1 staff shop server actions (docs/specs/shop-partner-p1.md §13.3). Same pattern as A2: no separate
 * app-side staff check, because every database function checks the staff session and the permission
 * itself. Each action validates its input, calls one function with the signed-in staff member's own
 * session client and logs one outcome. Reasons, values and paths are never logged.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Fail = { ok: false; error: ShopErrorKey };

function fail(error: ShopErrorKey): Fail {
  adminLog("admin.action", { outcome: error });
  return { ok: false, error };
}

function okLog(): void {
  adminLog("admin.action", { outcome: "ok" });
}

function cleanReason(value: unknown): string | null {
  const reason = String(value ?? "").trim();
  return reason.length > SHOP_LIMITS.reasonMax ? null : reason;
}

export async function loadShopPage(input: {
  view: string;
  q?: string;
  after: unknown;
}): Promise<({ ok: true } & ShopListPage) | Fail> {
  const search = parseShopSearch(input.q);
  const after = parseCursor(input.after);
  if (search.invalid || !after) return fail("invalid_input");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_shop_list", {
    p_view: parseShopView(input.view),
    p_limit: SHOP_PAGE_SIZE,
    p_after: after as unknown as Json,
    ...(search.q ? { p_search: search.q } : {}),
  });
  if (error) return fail(toShopError(error));
  const page = parseShopListPage(data);
  return page ? { ok: true, ...page } : fail("unavailable");
}

export async function loadChangePage(input: {
  status: string;
  kind?: string;
  after: unknown;
}): Promise<({ ok: true } & ChangeListPage) | Fail> {
  const after = parseTimeCursor(input.after);
  const kind = parseChangeKind(input.kind);
  if (!after || (input.kind && !kind)) return fail("invalid_input");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_change_requests", {
    p_status: parseChangeStatus(input.status),
    p_limit: SHOP_PAGE_SIZE,
    p_after: after as unknown as Json,
    ...(kind ? { p_kind: kind } : {}),
  });
  if (error) return fail(toShopError(error));
  const page = parseChangeListPage(data);
  return page ? { ok: true, ...page } : fail("unavailable");
}

export async function loadHistoryPage(input: {
  shopId: string;
  before: unknown;
}): Promise<({ ok: true } & HistoryPage) | Fail> {
  const before = parseTimeCursor(input.before);
  if (!UUID.test(String(input.shopId ?? "")) || !before) return fail("invalid_input");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_shop_history", {
    p_partner: input.shopId,
    p_before: before as unknown as Json,
    p_limit: HISTORY_PAGE_SIZE,
  });
  if (error) return fail(toShopError(error));
  const page = parseHistoryPage(data);
  return page ? { ok: true, ...page } : fail("unavailable");
}

/** Approve, request changes, pause, resume (admin_decide_shop_profile) or re-verify. */
export async function decideProfile(input: {
  shopId: string;
  decision: string;
  reason?: string;
}): Promise<{ ok: true; decision: ProfileDecision } | Fail> {
  const shopId = String(input.shopId ?? "");
  const decision = String(input.decision ?? "") as ProfileDecision;
  const reason = cleanReason(input.reason);
  if (!UUID.test(shopId) || !PROFILE_DECISIONS.includes(decision) || reason === null)
    return fail("invalid_input");
  const supabase = await createClient();
  const { error } =
    decision === "reverify"
      ? await supabase.rpc("admin_record_shop_reverification", {
          p_partner: shopId,
          p_reason: reason,
        })
      : await supabase.rpc("admin_decide_shop_profile", {
          p_partner: shopId,
          p_decision: decision,
          p_reason: reason,
        });
  if (error) return fail(toShopError(error));
  okLog();
  return { ok: true, decision };
}

/** Approve (applied atomically) or reject one pending change request. */
export async function decideChange(input: {
  requestId: string;
  decision: string;
  reason?: string;
}): Promise<{ ok: true; decision: "approve" | "reject" } | Fail> {
  const requestId = String(input.requestId ?? "");
  const decision = String(input.decision ?? "");
  const reason = cleanReason(input.reason);
  if (!UUID.test(requestId) || (decision !== "approve" && decision !== "reject") || reason === null)
    return fail("invalid_input");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_decide_shop_change", {
    p_id: requestId,
    p_decision: decision,
    p_reason: reason,
  });
  if (error) return fail(toShopError(error));
  okLog();
  return { ok: true, decision };
}

/**
 * Download (D4, as A2): the audited open, then the first 16 bytes compared with the declared type,
 * then a 60 s download link. Only the download link reaches the browser.
 */
export async function openShopFile(input: {
  fileId: string;
}): Promise<{ ok: true; url: string } | Fail> {
  const fileId = String(input.fileId ?? "");
  if (!UUID.test(fileId)) return fail("invalid_input");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_open_shop_file", { p_file: fileId });
  if (error) return fail(toShopError(error));
  const file = data?.[0];
  if (!file) return fail("file_unavailable");
  const head = await readFileHead(supabase, PARTNER_DOCUMENTS_BUCKET, file.storage_path);
  if (!head) return fail("file_unavailable");
  if (detectFileType(head) !== file.declared_mime) return fail("type_mismatch");
  const url = await createSignedFileUrl(supabase, PARTNER_DOCUMENTS_BUCKET, file.storage_path, {
    download: true,
  });
  if (!url) return fail("file_unavailable");
  okLog();
  return { ok: true, url };
}

/**
 * P3 licence decision (docs/specs/partner-p3-document-verification.md §3.5): verify, or reject with
 * a staff reason written for the partner. The reason is never logged.
 */
export async function decideLicence(input: {
  shopId: string;
  kind: string;
  decision: string;
  reason?: string;
}): Promise<{ ok: true } | Fail> {
  const shopId = String(input.shopId ?? "");
  const kind = String(input.kind ?? "");
  const decision = String(input.decision ?? "");
  const reason = cleanReason(input.reason);
  if (
    !UUID.test(shopId) ||
    (kind !== "drug_licence" && kind !== "shop_registration") ||
    (decision !== "verify" && decision !== "reject") ||
    reason === null
  )
    return fail("invalid_input");
  const supabase = await createClient();
  const { error } =
    decision === "verify"
      ? await supabase.rpc("admin_verify_shop_licence", { p_partner: shopId, p_kind: kind })
      : await supabase.rpc("admin_reject_shop_licence", {
          p_partner: shopId,
          p_kind: kind,
          p_reason: reason,
        });
  if (error) return fail(toShopError(error));
  okLog();
  return { ok: true };
}

/**
 * P2 escalation actions (docs/specs/shop-partner-p2-staff-alerts-escalation.md §4.4): one database
 * function each, with the staff member's own session. The reason is staff-only and never logged.
 */
export async function escalateItem(input: {
  target: string;
  id: string;
  action: string;
  reason: string;
}): Promise<{ ok: true } | Fail> {
  const id = String(input.id ?? "");
  const target = String(input.target ?? "");
  const action = String(input.action ?? "");
  const reason = cleanReason(input.reason);
  if (
    !UUID.test(id) ||
    (target !== "change" && target !== "profile") ||
    (action !== "escalate" && action !== "send_back") ||
    reason === null
  )
    return fail("invalid_input");
  const fn =
    target === "change"
      ? action === "escalate"
        ? "admin_escalate_shop_change"
        : "admin_send_back_shop_change"
      : action === "escalate"
        ? "admin_escalate_shop_profile"
        : "admin_send_back_shop_profile";
  const args =
    target === "change" ? { p_id: id, p_reason: reason } : { p_partner: id, p_reason: reason };
  const supabase = await createClient();
  const { error } = await (
    supabase.rpc as unknown as (
      name: string,
      a: Record<string, unknown>,
    ) => PromiseLike<{ error: { message?: string } | null }>
  )(fn, args);
  if (error) return fail(toShopError(error));
  okLog();
  return { ok: true };
}
