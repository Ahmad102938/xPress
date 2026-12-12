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
});
