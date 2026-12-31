import { describe, expect, it } from "vitest";
import { parseDoctorProfile } from "./data";

describe("C3b-2 doctor profile payload", () => {
  it("reads changes, the agreement and the credentials_changed state", () => {
    const d = parseDoctorProfile({
      reference: "DOC-ABCDEF",
      verification: { state: "credentials_changed" },
      agreement: { uploaded_on: "2026-12-12" },
      changes: [
        { id: "x", kind: "name", proposed: { full_name: "Dr New" }, status: "pending" },
        { id: "y", kind: "bogus", proposed: {}, status: "pending" },
        {
          id: "z",
          kind: "registration",
          proposed: {},
          status: "rejected",
          decision_reason: "Unclear",
        },
      ],
    });
    expect(d?.verification.state).toBe("credentials_changed");
    expect(d?.agreementUploadedOn).toBe("2026-12-12");
    expect(d?.changes.map((c) => c.id)).toEqual(["x", "z"]);
    expect(d?.changes[1]?.decisionReason).toBe("Unclear");
  });
  it("falls back safely on an older payload", () => {
    const d = parseDoctorProfile({ reference: "DOC-ABCDEF" });
    expect(d?.changes).toEqual([]);
    expect(d?.agreementUploadedOn).toBeNull();
    expect(d?.verification.state).toBe("registered");
  });
  it("DP1: reads lists, the photo key, first fills and an education request", () => {
    const d = parseDoctorProfile({
      reference: "DOC-ABCDEF",
      conditions: ["diabetes", 4],
      condition_options: [{ slug: "diabetes", en: "Diabetes", hi: "डायबिटीज़" }, { slug: "x" }],
      experience: [{ role: "Consultant", place: "Test Clinic", start_year: 2015, end_year: null }],
      registration_year: 2009,
      photo: "abcd1234",
      first_fill: { registration_year: false, education: true },
      changes: [
        {
          id: "e",
          kind: "education",
          status: "pending",
          proposed: { entries: [{ degree: "MBBS", institution: "Test College", end_year: 2009 }] },
        },
      ],
    });
    expect(d?.conditions).toEqual(["diabetes"]);
    expect(d?.conditionOptions).toHaveLength(1);
    expect(d?.experience[0]?.endYear).toBeNull();
    expect(d?.registrationYear).toBe("2009");
    expect(d?.photoKey).toBe("abcd1234");
    expect(d?.firstFill).toEqual({ registrationYear: false, education: true });
    expect(d?.changes[0]?.entries?.[0]?.title).toBe("MBBS");
  });
});
