/**
 * C11 (docs/specs/clinic-c11-tags-and-photos.md §6.3): reads a JPEG's frame size and whether it still carries
 * an Exif segment, from its first bytes, without decoding it. The server uses it before a photo goes public:
 * real JPEG, at most 4000 px a side (no decompression bombs on phones), no Exif (location data must have been
 * removed by the browser re-encode). Null when the bytes are not a JPEG or the frame header is not in them.
 */
export interface JpegHeader {
  width: number;
  height: number;
  hasExif: boolean;
}

export const PHOTO_MAX_SIDE_PX = 4000;
/** Bytes the server reads: enough to pass the JFIF/Exif segments and reach the frame header. */
export const JPEG_HEAD_BYTES = 65_536;

const EXIF = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"

export function readJpegHeader(bytes: Uint8Array): JpegHeader | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let hasExif = false;
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1] ?? 0;
    if (marker === 0xff) {
      i += 1; // fill byte
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2; // markers without a length
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // end of image or scan before any frame header
    const length = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    if (length < 2) return null;
    if (marker === 0xe1 && EXIF.every((b, k) => bytes[i + 4 + k] === b)) hasExif = true;
    const isFrame =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) {
      if (i + 8 >= bytes.length) return null;
      const height = ((bytes[i + 5] ?? 0) << 8) | (bytes[i + 6] ?? 0);
      const width = ((bytes[i + 7] ?? 0) << 8) | (bytes[i + 8] ?? 0);
      return { width, height, hasExif };
    }
    i += 2 + length;
  }
  return null;
}

/** True when the header passes the photo rules. */
export function photoHeaderOk(header: JpegHeader | null): boolean {
  return (
    header !== null &&
    !header.hasExif &&
    header.width >= 1 &&
    header.height >= 1 &&
    header.width <= PHOTO_MAX_SIDE_PX &&
    header.height <= PHOTO_MAX_SIDE_PX
  );
}
