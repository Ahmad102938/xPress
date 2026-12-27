import type { PatientAppointmentDetail } from "./data";

/**
 * PA1 (docs/specs/patient-appointment-detail.md §5.2): the timeline steps. Done steps come only from the database's
 * history; what is still to come depends on the database's `phase`, so there is no clock here.
 * `key` is a message key under `appointments.detail`.
 */
export type TimelineStep =
  { key: string; state: "done"; at: string } | { key: string; state: "next" | "note" };

export function timelineSteps(
  d: Pick<PatientAppointmentDetail, "history" | "phase" | "status">,
): TimelineStep[] {
  const done: TimelineStep[] = d.history.map((h) => ({
    key:
      h.event === "cancelled"
        ? `events.cancelled${h.side ? `_${h.side}` : ""}`
        : `events.${h.event}`,
    state: "done",
    at: h.at,
  }));
  const after: TimelineStep[] =
    d.phase === "ahead"
      ? d.status === "checked_in"
        ? [{ key: "steps.visit", state: "next" }]
        : d.status === "confirmed"
          ? [
              { key: "steps.arrive", state: "next" },
              { key: "steps.visit", state: "next" },
            ]
          : []
      : d.phase === "awaiting"
        ? [{ key: "steps.awaiting", state: "note" }]
        : d.phase === "unrecorded"
          ? [{ key: "steps.unrecorded", state: "note" }]
          : [];
  return [...done, ...after];
}
