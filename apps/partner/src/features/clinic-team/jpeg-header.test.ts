import { describe, expect, it } from "vitest";
import { photoHeaderOk, readJpegHeader } from "./jpeg-header";

/** A minimal JPEG prefix: SOI, optional segments, then a baseline frame header (SOF0). */
function jpeg(width: number, height: number, segments: number[][] = []): Uint8Array {
  const sof = [
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x03,
  ];
  return new Uint8Array([0xff, 0xd8, ...segments.flat(), ...sof, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
}
const jfif = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0];
const exif = [0xff, 0xe1, 0x00, 0x0a, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0, 0];

describe("readJpegHeader", () => {
  it("reads the frame size after other segments", () => {
    expect(readJpegHeader(jpeg(1600, 1200, [jfif]))).toEqual({
      width: 1600,
      height: 1200,
      hasExif: false,
    });
  });
  it("notices an Exif segment", () => {
    expect(readJpegHeader(jpeg(800, 600, [exif]))?.hasExif).toBe(true);
  });
  it("refuses bytes that are not a JPEG, or end before the frame header", () => {
    expect(readJpegHeader(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(readJpegHeader(new Uint8Array([0xff, 0xd8, ...jfif]))).toBeNull();
    expect(readJpegHeader(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02]))).toBeNull();
  });
});

describe("photoHeaderOk", () => {
  it("accepts a clean JPEG up to 4000 px a side", () => {
    expect(photoHeaderOk(readJpegHeader(jpeg(4000, 3000, [jfif])))).toBe(true);
  });
  it("refuses oversized frames, Exif data and unreadable headers", () => {
    expect(photoHeaderOk(readJpegHeader(jpeg(4001, 100)))).toBe(false);
    expect(photoHeaderOk(readJpegHeader(jpeg(100, 30000)))).toBe(false);
    expect(photoHeaderOk(readJpegHeader(jpeg(800, 600, [exif])))).toBe(false);
    expect(photoHeaderOk(null)).toBe(false);
  });
});
