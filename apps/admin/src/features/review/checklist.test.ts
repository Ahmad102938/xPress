import { describe, expect, it } from "vitest";
import { checklistEntries, entryKey, toReviewItems } from "./checklist";
import type { ReviewDocument } from "./schema";

const doc = (id: string, review_state: ReviewDocument["review_state"]): ReviewDocument => ({
  id,
  doc_type: "drug_licence",
  declared_mime: "application/pdf",
  size_bytes: 1000,
  review_state,
  uploaded_at: null,
});

describe("checklist (A2 §9.2)", () => {
  const entries = checklistEntries([doc("d-up", "uploaded"), doc("d-nr", "needs_replacement")]);

  it("offers the six sections and uploaded documents only", () => {
    expect(entries.map(entryKey)).toEqual([
      "section:business",
      "section:gstin",
      "section:pan",
      "section:address",
      "section:contact",
      "section:type_details",
      "document:d-up",
    ]);
  });

  it("maps ticked entries with notes to review items", () => {
    const items = toReviewItems(
      entries,
      { "section:pan": "  Re-enter the PAN ", "document:d-up": "Upload a clearer scan" },
      new Set(["section:pan", "document:d-up"]),
    );
    expect(items).toEqual([
      { target_type: "section", target_key: "pan", partner_note: "Re-enter the PAN" },
      { target_type: "document", target_key: "d-up", partner_note: "Upload a clearer scan" },
    ]);
  });

  it("ignores unticked entries", () => {
    expect(toReviewItems(entries, { "section:pan": "x" }, new Set())).toEqual([]);
  });

  it.each(["", "   ", "a".repeat(501)])("refuses a ticked entry with note %j", (note) => {
    expect(toReviewItems(entries, { "section:pan": note }, new Set(["section:pan"]))).toBeNull();
  });
});
