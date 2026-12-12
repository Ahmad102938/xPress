import { describe, expect, it } from "vitest";
import { doctorChangeInput, doctorFileStartInput } from "./clinic-team";

const ws = "11111111-1111-4111-8111-111111111111";
const file = "22222222-2222-4222-8222-222222222222";

describe("C3b-2 doctor change input", () => {
  it("accepts each kind with its fields", () => {
    expect(
      doctorChangeInput.safeParse({
        workspaceId: ws,
        kind: "name",
        fileId: file,
        fullName: "Dr A B",
      }).success,
    ).toBe(true);
    expect(
      doctorChangeInput.safeParse({ workspaceId: ws, kind: "consult_mode", consultMode: "online" })
        .success,
    ).toBe(true);
  });
  it("follows the application limits", () => {
    expect(
      doctorChangeInput.safeParse({
        workspaceId: ws,
        kind: "name",
        fileId: file,
        fullName: "a".repeat(81),
      }).success,
    ).toBe(false);
    expect(
      doctorChangeInput.safeParse({
        workspaceId: ws,
        kind: "registration",
        fileId: file,
        registrationNumber: "AB",
        stateCouncil: "MP",
      }).success,
    ).toBe(false);
  });
  it("needs proof for credentials and none for the mode", () => {
    expect(
      doctorChangeInput.safeParse({ workspaceId: ws, kind: "name", fullName: "Dr A B" }).success,
    ).toBe(false);
    expect(
      doctorChangeInput.safeParse({
        workspaceId: ws,
        kind: "consult_mode",
        consultMode: "online",
        fileId: file,
      }).success,
    ).toBe(false);
  });
  it("accepts only a PDF agreement up to 5 MB", () => {
    const base = { workspaceId: ws, purpose: "agreement", size: 1000 };
    expect(doctorFileStartInput.safeParse({ ...base, mime: "application/pdf" }).success).toBe(true);
    expect(doctorFileStartInput.safeParse({ ...base, mime: "image/png" }).success).toBe(false);
    expect(
      doctorFileStartInput.safeParse({ ...base, mime: "application/pdf", size: 6_000_000 }).success,
    ).toBe(false);
    expect(
      doctorFileStartInput.safeParse({ ...base, purpose: "credential_proof", mime: "image/png" })
        .success,
    ).toBe(true);
  });
});
