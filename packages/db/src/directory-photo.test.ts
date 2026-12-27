import { beforeEach, describe, expect, it, vi } from "vitest";

// C11 (docs/specs/clinic-c11-tags-and-photos.md §6.3): the patient photo read.
const rpc = vi.fn();
const download = vi.fn();
vi.mock("./admin", async (orig) => ({
  ...(await orig<object>()),
  createAdminClient: () => ({
    rpc: (...a: unknown[]) => rpc(...a),
    storage: { from: () => ({ download: (...a: unknown[]) => download(...a) }) },
  }),
}));

import { directoryEntrySchema, directoryPhoto } from "./directory";

const REF = "CLN-ABCD23";
const PHOTO = "b1000000-0000-4000-8000-000000000001";
const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0])]);

describe("directoryPhoto", () => {
  beforeEach(() => {
    rpc.mockReset();
    download.mockReset();
  });

  it("serves a visible photo's JPEG bytes, by the photo id", async () => {
    rpc.mockResolvedValue({ data: { path: "u/f.jpg", mime: "image/jpeg" }, error: null });
    download.mockResolvedValue({ data: jpeg, error: null });
    const photo = await directoryPhoto(REF, PHOTO);
    expect(photo?.mime).toBe("image/jpeg");
    expect(rpc).toHaveBeenCalledWith("directory_clinic_photo", {
      p_reference: REF,
      p_photo: PHOTO,
    });
    expect(download).toHaveBeenCalledWith("u/f.jpg");
  });

  it("refuses bad input before asking the database", async () => {
    expect(await directoryPhoto("SHP-ABCD23", PHOTO)).toBeNull();
    expect(await directoryPhoto(REF, "../etc")).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["no photo (hidden, removed or unlisted)", { data: null, error: null }, jpeg],
    ["a non-JPEG type", { data: { path: "u/f.png", mime: "image/png" }, error: null }, jpeg],
    [
      "bytes that are not a JPEG",
      { data: { path: "u/f.jpg", mime: "image/jpeg" }, error: null },
      new Blob(["<svg>"]),
    ],
    [
      "an oversized file",
      { data: { path: "u/f.jpg", mime: "image/jpeg" }, error: null },
      new Blob([new Uint8Array(2_097_153)]),
    ],
  ])("fails closed on %s", async (_l, answer, blob) => {
    rpc.mockResolvedValue(answer);
    download.mockResolvedValue({ data: blob, error: null });
    expect(await directoryPhoto(REF, PHOTO)).toBeNull();
  });
});

describe("clinic entry schema (C11)", () => {
  const base = { reference: REF, name: "Test Clinic", type: "clinic", address: {} };
  it("accepts tags and photos, and entries without them", () => {
    expect(directoryEntrySchema.safeParse(base).success).toBe(true);
    const parsed = directoryEntrySchema.safeParse({
      ...base,
      custom_facilities: ["Dental chair"],
      photos: [{ id: PHOTO }],
    });
    expect(parsed.success).toBe(true);
  });
  it("refuses more than 8 photos or a non-uuid id", () => {
    expect(directoryEntrySchema.safeParse({ ...base, photos: [{ id: "x" }] }).success).toBe(false);
    expect(
      directoryEntrySchema.safeParse({ ...base, photos: Array(9).fill({ id: PHOTO }) }).success,
    ).toBe(false);
  });
});
