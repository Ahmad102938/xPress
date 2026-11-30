import { describe, expect, it } from "vitest";
import { partnerDashboardCards } from "./dashboard";

const OFF = { medicineSales: false, onlinePrescribing: false };

describe("partnerDashboardCards", () => {
  it("gives each partner type its own dashboard", () => {
    expect(partnerDashboardCards("shop", OFF)).toEqual([
      "shopProfile",
      "hours",
      "services",
      "requests",
      "earnings",
    ]);
    expect(partnerDashboardCards("clinic", OFF)).toEqual([
      "clinicProfile",
      "doctors",
      "schedules",
      "bookings",
      "earnings",
    ]);
    expect(partnerDashboardCards("independent_doctor", OFF)).toEqual([
      "doctorProfile",
      "availability",
      "appointments",
      "fees",
      "earnings",
    ]);
  });

  it("shows Orders to shops only when medicineSales is on", () => {
    expect(partnerDashboardCards("shop", { ...OFF, medicineSales: true })).toContain("orders");
    expect(partnerDashboardCards("clinic", { ...OFF, medicineSales: true })).not.toContain(
      "orders",
    );
  });

  it("shows consultations to doctors only when onlinePrescribing is on", () => {
    expect(
      partnerDashboardCards("independent_doctor", { ...OFF, onlinePrescribing: true }),
    ).toContain("consultations");
    expect(partnerDashboardCards("clinic", { ...OFF, onlinePrescribing: true })).not.toContain(
      "consultations",
    );
  });
});
