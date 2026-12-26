import { describe, expect, it } from "vitest";
import {
  exifOrientation,
  orientationSegment,
  stripJpegMetadata,
  stripPngMetadata,
} from "./image-bytes";

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(
    parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)),
  );
const segment = (marker: number, payload: Uint8Array) =>
  bytes([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff], [...payload]);

/** An EXIF payload (little-endian, like most phones) with orientation and a fake GPS pointer. */
function exif(orientation: number) {
  return bytes(
    "Exif\0\0",
    "II",
    [0x2a, 0x00, 0x08, 0x00, 0x00, 0x00],
    [0x02, 0x00],
    [0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, orientation, 0x00, 0x00, 0x00],
    [0x25, 0x88, 0x04, 0x00, 0x01, 0x00, 0x00, 0x00, 0x99, 0x00, 0x00, 0x00], // GPS IFD
    [0x00, 0x00, 0x00, 0x00],
    "GPS 23.2599N 77.4126E",
  );
}
const SCAN = bytes([0xff, 0xda, 0x00, 0x04, 0x01, 0x02], [0x11, 0x22, 0x33], [0xff, 0xd9]);
const JFIF = segment(0xe0, bytes("JFIF\0", [1, 1, 0, 0, 1, 0, 1, 0, 0]));
const ICC = segment(0xe2, bytes("ICC_PROFILE\0", [1, 1, 9, 9]));
const DQT = segment(0xdb, bytes([0, 1, 2, 3]));
const text = (u: Uint8Array) => String.fromCharCode(...u);

describe("JPEG metadata removal (lossless)", () => {
  it("drops EXIF/XMP/comments, keeps JFIF, colour profile, tables and image data byte for byte", () => {
    const xmp = segment(0xe1, bytes("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta owner='A'/>"));
    const comment = segment(0xfe, bytes("taken at home"));
    const input = bytes(
      [0xff, 0xd8],
      [...JFIF],
      [...segment(0xe1, exif(1))],
      [...xmp],
      [...ICC],
      [...comment],
      [...DQT],
      [...SCAN],
    );
    const out = stripJpegMetadata(input)!;
    expect(text(out)).not.toMatch(/GPS|xmpmeta|taken at home|Exif/);
    expect(out).toEqual(bytes([0xff, 0xd8], [...JFIF], [...ICC], [...DQT], [...SCAN]));
  });
  it("keeps only the orientation so portrait photos aren't shown sideways", () => {
    const input = bytes([0xff, 0xd8], [...segment(0xe1, exif(6))], [...DQT], [...SCAN]);
    const out = stripJpegMetadata(input)!;
    expect(out).toEqual(bytes([0xff, 0xd8], [...orientationSegment(6)], [...DQT], [...SCAN]));
    expect(text(out)).not.toMatch(/GPS/);
    expect(exifOrientation(orientationSegment(6).subarray(4))).toBe(6);
  });
  it("refuses anything it can't parse safely (the caller re-encodes instead)", () => {
    expect(stripJpegMetadata(bytes([0x89, 0x50]))).toBeNull();
    expect(stripJpegMetadata(bytes([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]))).toBeNull(); // bad length
    expect(stripJpegMetadata(bytes([0xff, 0xd8], [...DQT]))).toBeNull(); // no image data
  });
  it("reads orientation in both byte orders, defaulting to 1", () => {
    expect(exifOrientation(exif(8))).toBe(8);
    expect(exifOrientation(bytes("XMP"))).toBe(1);
  });
});

describe("PNG metadata removal (lossless)", () => {
  const chunk = (type: string, data: number[] | string) => {
    const d = typeof data === "string" ? [...data].map((c) => c.charCodeAt(0)) : data;
    return bytes([0, 0, d.length >> 8, d.length & 0xff], type, d, [1, 2, 3, 4]);
  };
  const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  it("drops text, EXIF and time chunks; keeps image chunks unchanged", () => {
    const ihdr = chunk("IHDR", [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
    const idat = chunk("IDAT", [9, 9, 9]);
    const iend = chunk("IEND", []);
    const input = bytes(
      SIG,
      [...ihdr],
      [...chunk("tEXt", "Author\0Ramesh")],
      [...chunk("eXIf", "GPS")],
      [...idat],
      [...chunk("tIME", [7, 7, 7, 7, 7, 7, 7])],
      [...iend],
    );
    expect(stripPngMetadata(input)).toEqual(bytes(SIG, [...ihdr], [...idat], [...iend]));
  });
  it("refuses a truncated or non-PNG file", () => {
    expect(stripPngMetadata(bytes([1, 2, 3]))).toBeNull();
    expect(stripPngMetadata(bytes(SIG, [0, 0, 0, 9], "IDAT", [1]))).toBeNull();
  });
});
