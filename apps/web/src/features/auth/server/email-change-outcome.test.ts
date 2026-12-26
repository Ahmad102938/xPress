import { describe, expect, it } from "vitest";
import { emailChangeOutcome } from "./email-change-outcome";

describe("emailChangeOutcome (docs/specs/auth-email-change-two-codes.md §4.3)", () => {
  const newEmail = "new@example.test";
  it("is done once the stored email is the new one", () => {
    expect(emailChangeOutcome({ storedEmail: newEmail, pendingEmail: null, newEmail })).toBe(
      "done",
    );
  });
  it("ignores case and spaces", () => {
    expect(
      emailChangeOutcome({ storedEmail: " New@Example.TEST", pendingEmail: null, newEmail }),
    ).toBe("done");
    expect(
      emailChangeOutcome({
        storedEmail: "old@example.test",
        pendingEmail: "NEW@example.test",
        newEmail,
      }),
    ).toBe("waiting");
  });
  it("waits while the change is still pending for this address", () => {
    expect(
      emailChangeOutcome({ storedEmail: "old@example.test", pendingEmail: newEmail, newEmail }),
    ).toBe("waiting");
  });
  it("fails when nothing is pending, or it is pending for another address", () => {
    expect(
      emailChangeOutcome({ storedEmail: "old@example.test", pendingEmail: null, newEmail }),
    ).toBe("failed");
    expect(
      emailChangeOutcome({ storedEmail: "old@example.test", pendingEmail: undefined, newEmail }),
    ).toBe("failed");
    expect(
      emailChangeOutcome({
        storedEmail: "old@example.test",
        pendingEmail: "other@example.test",
        newEmail,
      }),
    ).toBe("failed");
    expect(emailChangeOutcome({ storedEmail: null, pendingEmail: null, newEmail })).toBe("failed");
  });
});
