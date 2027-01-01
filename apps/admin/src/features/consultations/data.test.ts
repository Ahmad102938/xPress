import { describe, expect, it, vi } from "vitest";
import en from "@/i18n/messages/en.json";
import { clock, parseConsultationFilter, parseConsultations } from "./data";

vi.mock("@acurexpress/db/server", () => ({ createClient: vi.fn() }));

describe("online consultations for HCQ", () => {
  it("reads rows and drops what it cannot trust", () => {
    const row = {
      id: "1",
      doctor_id: "2",
      starts_at: "2027-01-05T04:30:00Z",
      status: "ended",
      needs_review: true,
      review_reasons: ["too_short", 4],
    };
    expect(parseConsultations([row, { id: "x" }, null])).toEqual([
      expect.objectContaining({ needsReview: true, reviewReasons: ["too_short"], result: null }),
    ]);
    expect(parseConsultations({})).toEqual([]);
  });
  it("shows minutes and seconds, and a dash while unknown", () => {
    expect([clock(754), clock(0), clock(null)]).toEqual(["12:34", "0:00", "–"]);
  });
  it("accepts only its own filters", () => {
    expect([parseConsultationFilter("review"), parseConsultationFilter("x")]).toEqual([
      "review",
      "all",
    ]);
  });
  it("has words for every result and reason the database can give", () => {
    expect(Object.keys(en.consultations.result).sort()).toEqual([
      "completed",
      "doctor_absent",
      "patient_absent",
      "technical_failure",
      "too_short",
    ]);
    for (const reason of [
      "too_short",
      "not_admitted",
      "nobody_came",
      "never_connected",
      "never_together",
      "missed_each_other",
      "short_wait",
      "webhooks_missing",
      "evidence_differs",
      "late_evidence",
      "doctor_unavailable",
    ])
      expect(en.consultations.reasons).toHaveProperty(reason);
  });
});
