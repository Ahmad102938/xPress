import { beforeEach, describe, expect, it, vi } from "vitest";

// DP2: the public doctor page's own reads.
const rpc = vi.fn();
const download = vi.fn();
vi.mock("./admin", async (orig) => ({
  ...(await orig<object>()),
  createAdminClient: () => ({
    rpc: (...a: unknown[]) => rpc(...a),
    storage: { from: () => ({ download: (...a: unknown[]) => download(...a) }) },
  }),
}));

import { directoryDoctorPhoto, getSimilarDoctors, getSiteOffers } from "./directory";

const REF = "DOC-ABCD23";
/** SOI, then a baseline frame header (SOF0) of the given size, then start of scan. */
const jpeg = (width: number, height: number, ...before: number[]) =>
  new Blob([
    new Uint8Array([
      ...[0xff, 0xd8, ...before, 0xff, 0xc0, 0x00, 0x11, 0x08],
      ...[height >> 8, height & 255, width >> 8, width & 255, 3],
      ...[1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xda, 0x00, 0x02],
    ]),
  ]);
const found = { data: { path: "u/d.jpg", mime: "image/jpeg" }, error: null };

beforeEach(() => {
  rpc.mockReset();
  download.mockReset();
});

describe("directoryDoctorPhoto", () => {
  it("serves the approved photo's bytes", async () => {
    rpc.mockResolvedValue(found);
    download.mockResolvedValue({ data: jpeg(800, 800), error: null });
    expect((await directoryDoctorPhoto(REF))?.mime).toBe("image/jpeg");
    expect(rpc).toHaveBeenCalledWith("directory_doctor_photo", { p_reference: REF });
    expect(download).toHaveBeenCalledWith("u/d.jpg");
  });

  it("refuses another type's reference before asking the database", async () => {
    expect(await directoryDoctorPhoto("CLN-ABCD23")).toBeNull();
    expect(await directoryDoctorPhoto("../etc")).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["no approved photo", { data: null, error: null }, jpeg(800, 800)],
    ["a database error", { data: null, error: { message: "x" } }, jpeg(800, 800)],
    ["a non-JPEG type", { data: { path: "u/d.png", mime: "image/png" }, error: null }, jpeg(9, 9)],
    ["bytes that are not a JPEG", found, new Blob(["<svg>"])],
    // An APP1 (Exif) block can carry a location, so such a file is never served.
    ["a file with an Exif block", found, jpeg(800, 800, 0xff, 0xe1, 0, 8, 69, 120, 105, 102, 0, 0)],
    ["an oversized file", found, new Blob([new Uint8Array(2_097_153)])],
  ])("is null for %s", async (_label, answer, blob) => {
    rpc.mockResolvedValue(answer);
    download.mockResolvedValue({ data: blob, error: null });
    expect(await directoryDoctorPhoto(REF)).toBeNull();
  });
});

describe("getSimilarDoctors", () => {
  const doctor = { reference: "DOC-ABCD24", name: "Dr Test", fee_paise: 50000, verified: false };

  it("keeps the database's order", async () => {
    const doctors = [doctor, { ...doctor, reference: "DOC-ABCD25" }];
    rpc.mockResolvedValue({ data: { doctors }, error: null });
    expect((await getSimilarDoctors(REF)).map((d) => d.reference)).toEqual([
      "DOC-ABCD24",
      "DOC-ABCD25",
    ]);
  });

  it.each([
    ["a database error", { data: null, error: { message: "x" } }],
    ["more than three", { data: { doctors: [1, 2, 3, 4].map(() => doctor) }, error: null }],
    ["a bad reference in the answer", { data: { doctors: [{ ...doctor, reference: "x" }] } }],
  ])("shows none on %s", async (_label, answer) => {
    rpc.mockResolvedValue(answer);
    expect(await getSimilarDoctors(REF)).toEqual([]);
  });

  it("asks nothing for a malformed reference", async () => {
    expect(await getSimilarDoctors("nope")).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("getSiteOffers", () => {
  const offer = {
    reference: "OFR-ABCD23",
    kind: "code",
    code: "TEST100",
    title_en: "100 off",
    title_hi: "100 off",
    first_visit_only: false,
    ends_at: "2027-01-10T00:00:00Z",
  };
  it("reads every site offer, or one doctor's with the clinics where it applies", async () => {
    rpc.mockResolvedValue({ data: [offer], error: null });
    expect((await getSiteOffers(null))[0]?.clinics).toEqual([]);
    expect(rpc).toHaveBeenLastCalledWith("directory_offers", {});
    rpc.mockResolvedValue({ data: [{ ...offer, clinics: ["CLN-ABCD23"] }], error: null });
    expect((await getSiteOffers(REF))[0]?.clinics).toEqual(["CLN-ABCD23"]);
    expect(rpc).toHaveBeenLastCalledWith("directory_offers", { p_doctor_reference: REF });
  });
  it.each([
    ["an error", { data: null, error: { code: "PGRST202" } }],
    ["an unknown shape", { data: [{ reference: "x" }], error: null }],
  ])("is empty for %s", async (_label, answer) => {
    rpc.mockResolvedValue(answer);
    expect(await getSiteOffers(null)).toEqual([]);
  });
});
