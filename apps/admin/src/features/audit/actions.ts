"use server";

import { auditPage, type AuditFilters, type AuditRow } from "@/features/staff/data";

/** "Load more" for the audit page: the next keyset page (audit.read checked in the database). */
export async function loadMoreAudit(input: {
  filters: AuditFilters;
  cursor: { at: string; id: string };
}): Promise<{ ok: true; rows: AuditRow[] } | { ok: false }> {
  try {
    return { ok: true, rows: await auditPage(input.filters, input.cursor) };
  } catch {
    return { ok: false };
  }
}
