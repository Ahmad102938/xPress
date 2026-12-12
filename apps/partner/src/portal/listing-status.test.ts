import { describe, expect, it, vi } from "vitest";

vi.mock("@acurexpress/db/server", () => ({ createClient: vi.fn() }));
const { parseListingStatus } = await import("./listing-status");
const { doctorModeFrom } = await import("./types");

describe("listing status (C1 §4, §7)", () => {
  it("parses a clinic status", () => {
    expect(
      parseListingStatus({
        reference: "CLN-ABC234",
        type: "clinic",
        listed: true,
        reasons: [],
        on_map: true,
      }),
    ).toEqual({ reference: "CLN-ABC234", type: "clinic", listed: true, reasons: [], onMap: true });
  });
  it("is never listed while a reason exists", () => {
    const s = parseListingStatus({
      reference: "DOC-ABC234",
      type: "independent_doctor",
      listed: true,
      reasons: ["hidden", 3],
      on_map: false,
    });
    expect(s).toMatchObject({ listed: false, reasons: ["hidden"] });
  });
  it.each([
    null,
    "x",
    {},
    { reference: "SHP-ABC234", type: "shop", reasons: [] },
    { reference: "CLN-ABC234", type: "shop", reasons: [] },
    { reference: "not-a-ref", type: "clinic", reasons: [] },
  ])("rejects malformed answers (%j) as no status", (raw) => {
    expect(parseListingStatus(raw)).toBeNull();
  });
});

describe("doctor mode label (C1 §7)", () => {
  it("online only when the doctor registered online", () => {
    expect(doctorModeFrom({ consult_mode: "online" })).toBe("online_only");
  });
  it.each([{ consult_mode: "at_clinic" }, { consult_mode: "both" }, {}, null, "online"])(
    "no label for %j",
    (details) => {
      expect(doctorModeFrom(details)).toBeNull();
    },
  );
});
