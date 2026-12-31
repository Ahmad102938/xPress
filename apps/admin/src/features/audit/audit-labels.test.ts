import { describe, expect, it } from "vitest";
import { AUDIT_ACTIONS } from "@/config/audit";
import en from "@/i18n/messages/en.json";
import { auditActorLabel } from "./components/audit-table";

/** BP0a B4: booking events in the audit viewer, with patients never named. */
describe("audit actor label", () => {
  const t = (k: string) => k;
  const staff = { s1: "Test Staff" };
  it.each([
    [{ actor_id: null, action: "appointment.booked" }, "patient"],
    [{ actor_id: null, action: "offer.used" }, "patient"],
    [{ actor_id: null, action: "review.submitted" }, "patient"],
    [{ actor_id: "s1", action: "offer.paused" }, "Test Staff"],
    [{ actor_id: null, action: "settlement.issued" }, "system"],
    [{ actor_id: "s1", action: "appointment.cancelled" }, "Test Staff"],
    [{ actor_id: "p1", action: "appointment.checked_in" }, "partner"],
    [{ actor_id: "p1", action: "clinic_lifecycle.paused" }, "partner"],
    [{ actor_id: "p1", action: "partner_application.submitted" }, "applicant"],
    [{ actor_id: "p1", action: "partner_document.uploaded" }, "applicant"],
  ])("%o → %s", (row, expected) => {
    expect(auditActorLabel(row, staff, t)).toBe(expected);
  });
});

describe("BP0a and OF1 audit actions", () => {
  const LISTED = [
    "appointment.booked",
    "appointment.rescheduled",
    "appointment.cancelled",
    "appointment.checked_in",
    "appointment.completed",
    "appointment.no_show",
    "clinic_lifecycle.paused",
    "clinic_lifecycle.resumed",
    "clinic_lifecycle.closed",
    "clinic_lifecycle.reopened",
    "settlement.issued",
    "settlement.settled",
    "staff.setting_changed",
    "settlement.payout_recorded",
    "settlement.offer_excluded",
    "settlement.adjusted",
    "clinic_profile.offers_accepted",
    "clinic_profile.offers_declined",
    "offer.created",
    "offer.updated",
    "offer.submitted",
    "offer.approved",
    "offer.rejected",
    "offer.withdrawn",
    "offer.activated",
    "offer.paused",
    "offer.resumed",
    "offer.ended",
    "offer.discarded",
    "offer.used",
  ];
  it("are offered in the filter and each has a readable label", () => {
    const actions = en.audit.actions as Record<string, Record<string, string>>;
    for (const a of LISTED) {
      expect(AUDIT_ACTIONS as readonly string[]).toContain(a);
      const [group, name] = a.split(".") as [string, string];
      expect(actions[group]?.[name], a).toBeTruthy();
    }
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
  });
  it("never offers patient sign-up events", () => {
    expect(AUDIT_ACTIONS.some((a) => a.startsWith("consent.") || a.startsWith("role."))).toBe(
      false,
    );
  });
});
