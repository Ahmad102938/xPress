import { describe, expect, it } from "vitest";
import type { DirectoryRow } from "@acurexpress/db/directory";
import { doctorPlace } from "./doctor-place";

const t = (key: string, v?: Record<string, string>) =>
  ({
    alsoOnline: "also online",
    "location.online": "Online consultation",
    "location.clinics": `At clinics in ${v?.cities}`,
    "location.registered": `Registered address: ${v?.city}`,
  })[key] ?? key;
const doctor = (extra: Partial<Extract<DirectoryRow, { type: "doctor" }>>) =>
  ({
    type: "doctor",
    reference: "DOC-ABCDEF",
    name: "Dr Test",
    online_only: false,
    badge: "registered",
    ...extra,
  }) as Extract<DirectoryRow, { type: "doctor" }>;

describe("doctorPlace (BP0a B2)", () => {
  it("shows the clinic cities, not the registration city", () => {
    expect(
      doctorPlace(
        doctor({ location: "clinics", clinic_cities: ["Bhopal", "Indore"], city: "Patna" }),
        t,
      ).text,
    ).toBe("At clinics in Bhopal, Indore");
  });
  it("labels the registration city when there is no live clinic", () => {
    expect(
      doctorPlace(doctor({ location: "registered", city: "Patna", consult_mode: "both" }), t).text,
    ).toBe("Registered address: Patna · also online");
  });
  it("online-only doctors show no place", () => {
    expect(doctorPlace(doctor({ location: "online", online_only: true }), t)).toEqual({
      text: "Online consultation",
      online: true,
    });
  });
  it("rows from an older database keep the old wording", () => {
    expect(doctorPlace(doctor({ city: "Patna", consult_mode: "at_clinic" }), t).text).toBe("Patna");
  });
});
