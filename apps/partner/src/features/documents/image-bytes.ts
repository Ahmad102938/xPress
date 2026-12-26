/**
 * Lossless metadata removal for uploaded photos (no re-encoding, so every pixel stays exactly as the
 * partner took it). Phone photos carry EXIF/XMP: GPS position, device, owner name, time. We drop those
 * segments byte for byte and keep only what decoding needs:
 * - JPEG: keep APP0 (JFIF), APP2 ICC_PROFILE (colour), APP14 Adobe (needed to decode CMYK/YCCK) and
 *   all image data; drop every other APPn and comments. The orientation flag is the one EXIF value
 *   kept (in a fresh 34-byte EXIF block) so a portrait photo of a certificate isn't shown sideways.
 * - PNG: drop the text, EXIF and time chunks; keep everything else.
 * Anything malformed returns null and the caller falls back to re-encoding. Pure: no DOM, testable.
 */

const SOI = 0xd8;
const SOS = 0xda;
const EOI = 0xd9;

function ascii(bytes: Uint8Array, at: number, text: string): boolean {
  if (at + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

/** EXIF orientation (1-8) from an APP1 payload that starts with "Exif\0\0", else 1. */
export function exifOrientation(payload: Uint8Array): number {
  if (!ascii(payload, 0, "Exif\0\0") || payload.length < 14) return 1;
  const tiff = 6;
  const little = ascii(payload, tiff, "II");
  if (!little && !ascii(payload, tiff, "MM")) return 1;
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const u16 = (at: number) => view.getUint16(at, little);
  const u32 = (at: number) => view.getUint32(at, little);
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > payload.length) return 1;
  const count = u16(ifd);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > payload.length) return 1;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

/** A minimal APP1 segment holding only the orientation tag (big-endian TIFF, one IFD entry). */
export function orientationSegment(orientation: number): Uint8Array {
  // prettier-ignore
  return new Uint8Array([
    0xff, 0xe1, 0x00, 0x22,                         // APP1, length 34
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00,             // "Exif\0\0"
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // "MM", 42, IFD0 at 8
    0x00, 0x01,                                     // one entry
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, // Orientation, SHORT, count 1
    0x00, orientation, 0x00, 0x00,                  // value
    0x00, 0x00, 0x00, 0x00,                         // no next IFD
  ]);
}

function keepJpegSegment(marker: number, payload: Uint8Array): boolean {
  if (marker === 0xe0) return true; // APP0 JFIF
  if (marker === 0xe2) return ascii(payload, 0, "ICC_PROFILE\0");
  if (marker === 0xee) return ascii(payload, 0, "Adobe");
  if (marker >= 0xe1 && marker <= 0xef) return false; // EXIF, XMP, IPTC, maker data
  if (marker === 0xfe) return false; // comment
  return true; // tables, frame headers, restart intervals...
}

/** The JPEG with its metadata removed (orientation kept), or null when it can't be parsed safely. */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== SOI) return null;
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let orientation = 1;
  let at = 2;
  while (at < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    let marker = bytes[at + 1] ?? -1;
    let start = at;
    while (marker === 0xff) {
      start++;
      marker = bytes[start + 1] ?? -1;
    }
    if (marker < 0) return null;
    if (marker === SOS) {
      parts.push(bytes.subarray(start)); // the image data and everything after it, untouched
      if (orientation !== 1) parts.splice(1, 0, orientationSegment(orientation));
      return concat(parts);
    }
    if (marker === EOI) return null; // no image data
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(bytes.subarray(start, start + 2));
      at = start + 2;
      continue;
    }
    if (start + 4 > bytes.length) return null;
    const length = ((bytes[start + 2] ?? 0) << 8) | (bytes[start + 3] ?? 0);
    const end = start + 2 + length;
    if (length < 2 || end > bytes.length) return null;
    const payload = bytes.subarray(start + 4, end);
    if (marker === 0xe1 && orientation === 1) orientation = exifOrientation(payload);
    if (keepJpegSegment(marker, payload)) parts.push(bytes.subarray(start, end));
    at = end;
  }
  return null;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_DROP = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

/** The PNG without its text/EXIF/time chunks, or null when it can't be parsed safely. */
export function stripPngMetadata(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 8 || PNG_SIGNATURE.some((b, i) => bytes[i] !== b)) return null;
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + at, 8);
    const length = view.getUint32(0);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const end = at + 12 + length;
    if (end > bytes.length) return null;
    if (!PNG_DROP.has(type)) parts.push(bytes.subarray(at, end));
    at = end;
    if (type === "IEND") return concat(parts);
  }
  return null;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
