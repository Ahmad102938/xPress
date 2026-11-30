import { PARTNER_SECTION_KEYS } from "@acurexpress/core";
import type { ReviewDocument } from "./schema";

/**
 * "Ask for changes" checklist entries and their review items (docs/specs/admin-a2-review-queues.md
 * §9.2). Only uploaded documents may be targets (partner_review_target_valid).
 */
export type ChecklistEntry =
  | { kind: "section"; key: (typeof PARTNER_SECTION_KEYS)[number] }
  | { kind: "document"; id: string; docType: string };

export type ReviewItem = {
  target_type: "section" | "document";
  target_key: string;
  partner_note: string;
};

export function checklistEntries(documents: readonly ReviewDocument[]): ChecklistEntry[] {
  return [
    ...PARTNER_SECTION_KEYS.map((key) => ({ kind: "section" as const, key })),
    ...documents
      .filter((doc) => doc.review_state === "uploaded")
      .map((doc) => ({ kind: "document" as const, id: doc.id, docType: doc.doc_type })),
  ];
}

export function entryKey(entry: ChecklistEntry): string {
  return entry.kind === "section" ? `section:${entry.key}` : `document:${entry.id}`;
}

/** Ticked entries with their notes -> review items; null when a note is empty or too long. */
export function toReviewItems(
  entries: readonly ChecklistEntry[],
  notes: Readonly<Record<string, string>>,
  ticked: ReadonlySet<string>,
): ReviewItem[] | null {
  const items: ReviewItem[] = [];
  for (const entry of entries) {
    const key = entryKey(entry);
    if (!ticked.has(key)) continue;
    const note = (notes[key] ?? "").trim();
    if (note.length < 1 || note.length > 500) return null;
    items.push(
      entry.kind === "section"
        ? { target_type: "section", target_key: entry.key, partner_note: note }
        : { target_type: "document", target_key: entry.id, partner_note: note },
    );
  }
  return items;
}
