// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const readFileHead = vi.fn();
const createSignedFileUrl = vi.fn();
const adminLog = vi.fn();

vi.mock("@acurexpress/db/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("@acurexpress/db/storage", () => ({
  PARTNER_DOCUMENTS_BUCKET: "partner-documents",
  readFileHead: (...args: unknown[]) => readFileHead(...args),
  createSignedFileUrl: (...args: unknown[]) => createSignedFileUrl(...args),
}));
vi.mock("@/lib/log", () => ({ adminLog: (...args: unknown[]) => adminLog(...args) }));

const { openDocument, revealTaxIds, addNote, decide, loadQueuePage } = await import("./actions");

const DOC = "c1000000-0000-4000-8000-000000000001";
const APP = "b1000000-0000-4000-8000-000000000002";
const PDF = new Uint8Array([
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0, 0, 0, 0, 0, 0, 0, 0,
]);
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0,
]);

beforeEach(() => {
  rpc.mockReset();
  readFileHead.mockReset();
  createSignedFileUrl.mockReset();
  adminLog.mockReset();
  rpc.mockResolvedValue({
    data: [{ storage_path: "owner/file.pdf", declared_mime: "application/pdf" }],
    error: null,
  });
});

describe("openDocument (A2 §9.4)", () => {
  it("signs a download link after the audited open and a matching type", async () => {
    readFileHead.mockResolvedValue(PDF);
    createSignedFileUrl.mockResolvedValue("https://signed/download");
    expect(await openDocument({ documentId: DOC })).toEqual({
      ok: true,
      url: "https://signed/download",
    });
    expect(rpc).toHaveBeenCalledWith("admin_open_partner_document", { p_id: DOC });
    expect(createSignedFileUrl).toHaveBeenCalledWith(
      expect.anything(),
      "partner-documents",
      "owner/file.pdf",
      { download: true },
    );
  });
  it("refuses a file whose bytes do not match the declared type, and logs no ids", async () => {
    readFileHead.mockResolvedValue(PNG);
    expect(await openDocument({ documentId: DOC })).toEqual({ ok: false, error: "type_mismatch" });
    expect(createSignedFileUrl).not.toHaveBeenCalled();
    expect(adminLog).toHaveBeenCalledWith("admin.action", { outcome: "type_mismatch" });
    expect(JSON.stringify(adminLog.mock.calls)).not.toContain(DOC);
  });
  it("treats a short or empty head as a mismatch", async () => {
    readFileHead.mockResolvedValue(new Uint8Array([0x25, 0x50]));
    expect(await openDocument({ documentId: DOC })).toEqual({ ok: false, error: "type_mismatch" });
  });
  it("returns file_unavailable when the head cannot be read", async () => {
    readFileHead.mockResolvedValue(null);
    expect(await openDocument({ documentId: DOC })).toEqual({
      ok: false,
      error: "file_unavailable",
    });
  });
  it("returns file_unavailable when signing fails", async () => {
    readFileHead.mockResolvedValue(PDF);
    createSignedFileUrl.mockResolvedValue(null);
    expect(await openDocument({ documentId: DOC })).toEqual({
      ok: false,
      error: "file_unavailable",
    });
  });
  it("maps database errors and refuses a malformed id without calling the database", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "not_found" } });
    expect(await openDocument({ documentId: DOC })).toEqual({ ok: false, error: "not_found" });
    expect(await openDocument({ documentId: "../etc" })).toEqual({
      ok: false,
      error: "invalid_input",
    });
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe("revealTaxIds", () => {
  it("returns the values and never logs them", async () => {
    rpc.mockResolvedValue({ data: [{ pan: "ABCDE1234F", gstin: "23ABCDE1234F1Z8" }], error: null });
    expect(await revealTaxIds({ applicationId: APP })).toEqual({
      ok: true,
      pan: "ABCDE1234F",
      gstin: "23ABCDE1234F1Z8",
    });
    expect(JSON.stringify(adminLog.mock.calls)).not.toMatch(/ABCDE1234F|23ABCDE/);
  });
});

describe("addNote", () => {
  it("trims and sends the note; never logs the text", async () => {
    rpc.mockResolvedValue({ data: "note-id", error: null });
    expect(await addNote({ applicationId: APP, body: "  Called the shop  " })).toEqual({
      ok: true,
      id: "note-id",
    });
    expect(rpc).toHaveBeenCalledWith("admin_add_partner_note", {
      p_id: APP,
      p_body: "Called the shop",
    });
    expect(JSON.stringify(adminLog.mock.calls)).not.toContain("Called");
  });
  it.each(["", "   ", "a".repeat(2001)])(
    "refuses %j without calling the database",
    async (body) => {
      expect(await addNote({ applicationId: APP, body })).toEqual({
        ok: false,
        error: "invalid_input",
      });
      expect(rpc).not.toHaveBeenCalled();
    },
  );
});

describe("decide", () => {
  it("sends the decision with trimmed items and the internal note", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const result = await decide({
      applicationId: APP,
      decision: "needs_changes",
      reason: " Fix the PAN ",
      items: [{ target_type: "section", target_key: "pan", partner_note: " Re-enter " }],
      internalNote: " checked with the licence ",
    });
    expect(result).toEqual({ ok: true, status: "needs_changes" });
    expect(rpc).toHaveBeenCalledWith("review_partner_application", {
      p_id: APP,
      p_decision: "needs_changes",
      p_reason: "Fix the PAN",
      p_items: [{ target_type: "section", target_key: "pan", partner_note: "Re-enter" }],
      p_internal_note: "checked with the licence",
    });
  });
  it.each(["suspended", "draft", "approve"])("refuses decision %s", async (decision) => {
    expect(await decide({ applicationId: APP, decision })).toEqual({
      ok: false,
      error: "invalid_input",
    });
  });
  it("maps a database refusal", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "invalid_transition" } });
    expect(await decide({ applicationId: APP, decision: "approved" })).toEqual({
      ok: false,
      error: "invalid_transition",
    });
  });
});

describe("loadQueuePage", () => {
  it("refuses a bad slug, cursor or 1-character search", async () => {
    const ok = { slug: "shop", view: "hcq", afterAt: "2026-11-30T10:00:00Z", afterId: APP };
    expect(await loadQueuePage({ ...ok, slug: "pharmacy" })).toEqual({
      ok: false,
      error: "invalid_input",
    });
    expect(await loadQueuePage({ ...ok, afterId: "x" })).toEqual({
      ok: false,
      error: "invalid_input",
    });
    expect(await loadQueuePage({ ...ok, q: "a" })).toEqual({ ok: false, error: "invalid_input" });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("asks for one look-ahead row and reports hasMore", async () => {
    rpc.mockResolvedValue({
      data: Array.from({ length: 26 }, (_, i) => ({ id: String(i) })),
      error: null,
    });
    const result = await loadQueuePage({
      slug: "doctor",
      view: "nonsense",
      afterAt: "2026-11-30T10:00:00Z",
      afterId: APP,
    });
    expect(result).toMatchObject({ ok: true, hasMore: true });
    expect(result.ok && result.rows).toHaveLength(25);
    expect(rpc).toHaveBeenCalledWith(
      "admin_partner_queue",
      expect.objectContaining({ p_type: "independent_doctor", p_view: "hcq", p_limit: 26 }),
    );
  });
});
