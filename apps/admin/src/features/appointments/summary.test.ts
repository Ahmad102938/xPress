import { describe, expect, it } from "vitest";
import {
  parseAppointmentFilter,
  parsePartnerId,
  summariseAppointments,
  type AdminAppointment,
} from "./data";

const visit = (id: string, startsAt: string, status = "confirmed"): AdminAppointment => ({
  id,
  reference: `APT-${id}`,
  clinic: { id: "c", name: "Test Clinic" },
  doctor: { id: "d", name: "Dr Test" },
  startsAt,
  status,
  cancelledSide: null,
  needsAttention: false,
});

describe("summariseAppointments (dashboard card)", () => {
  const now = new Date("2026-12-26T06:00:00Z"); // 11:30 IST
  it("counts today in IST, upcoming active visits, and lists the next five soonest first", () => {
    const all = [
      visit("a", "2026-12-28T05:00:00Z"),
      visit("b", "2026-12-26T08:00:00Z"),
      visit("c", "2026-12-26T04:00:00Z", "completed"),
      visit("d", "2026-12-26T09:00:00Z", "cancelled"),
      visit("e", "2026-12-25T19:00:00Z"), // 00:30 IST on the 26th, already past
    ];
    const s = summariseAppointments(all, [all[0]!], now);
    expect(s.today).toBe(3); // b, c, e (cancelled d left out)
    expect(s.upcoming).toBe(2);
    expect(s.attention).toBe(1);
    expect(s.capped).toBe(false);
    expect(s.next.map((v) => v.id)).toEqual(["b", "a"]);
  });
  it("says the counts are 'at least' when the list was full", () => {
    const all = Array.from({ length: 200 }, (_, i) => visit(String(i), "2027-01-01T05:00:00Z"));
    expect(summariseAppointments(all, [], now).capped).toBe(true);
  });
});

describe("URL filters", () => {
  it("accepts only known statuses and real ids", () => {
    expect(parseAppointmentFilter("no_show")).toBe("no_show");
    expect(parseAppointmentFilter("everything")).toBe("all");
    expect(parsePartnerId("3F1C2D4E-5A6B-4C7D-8E9F-0A1B2C3D4E5F")).toBe(
      "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
    );
    expect(parsePartnerId("'; drop")).toBeNull();
  });
});
