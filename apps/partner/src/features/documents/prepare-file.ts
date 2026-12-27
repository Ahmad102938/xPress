import { MAX_DOCUMENT_BYTES, type DocumentMime } from "@acurexpress/core";
import { stripJpegMetadata, stripPngMetadata } from "./image-bytes";

/**
 * Client file preparation before upload (T5-4, updated 2026-12-25). Two profiles, chosen by the caller:
 *
 * - "evidence": legal and verification documents HCQ reads (ID, licences, registrations, certificates,
 *   the name-board photo). Kept ORIGINAL: a JPEG or PNG keeps every pixel; only its metadata (GPS,
 *   device, owner) is removed, losslessly. Only when the original can't be stored as is (HEIC/WebP, or
 *   over 5 MB) is it re-encoded, at the highest quality that fits, so small print stays readable.
 * - "display": images shown in the product (logos; later shop and medicine photos). Resized so the long
 *   side is at most 1024 px and re-encoded (JPEG 0.82; PNG only when it really has transparent pixels),
 *   which also removes all metadata. If the original is already small and the right size, the smaller of
 *   it (metadata stripped) and the re-encode wins.
 *
 * - "photo" (C11 clinic photos, docs/specs/clinic-c11-tags-and-photos.md §6.3): always a JPEG, long side at most
 *   1600 px, quality 0.82 (then 0.7) within 2 MB; metadata (GPS) removed by the re-encode or the strip.
 *
 * PDFs are never changed. The server still checks type (magic bytes) and size: the browser is not trusted.
 * No library: createImageBitmap applies the EXIF orientation and decodes off the main thread.
 */

export type ImageProfile = "evidence" | "display" | "photo";

export const DISPLAY_MAX_SIDE = 1024;
const DISPLAY_QUALITY = 0.82;
export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_MAX_BYTES = 2_097_152;
const PHOTO_QUALITIES = [0.82, 0.7] as const;
/** Re-encode steps for evidence that can't be kept as is: largest and sharpest first. */
const EVIDENCE_STEPS = [
  { side: 4000, quality: 0.92 },
  { side: 3200, quality: 0.9 },
  { side: 2400, quality: 0.88 },
] as const;

export type Prepared =
  | { ok: true; file: Blob; mime: DocumentMime; size: number }
  | { ok: false; reason: "unsupported" | "too_large" | "wrong_type" };

/** The output type for an input type, or null when the file can't be accepted. */
export function targetMime(
  inputType: string,
  allowed: readonly DocumentMime[],
): DocumentMime | null {
  if (inputType === "application/pdf")
    return allowed.includes("application/pdf") ? "application/pdf" : null;
  if (inputType === "image/png") return allowed.includes("image/png") ? "image/png" : null;
  if (
    inputType === "image/jpeg" ||
    inputType === "image/heic" ||
    inputType === "image/heif" ||
    inputType === "image/webp"
  ) {
    return allowed.includes("image/jpeg") ? "image/jpeg" : null;
  }
  return null;
}

/** Scaled size so the long side is at most `max`. */
export function fitWithin(
  width: number,
  height: number,
  max: number,
): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= max) return { width, height };
  const scale = max / long;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** Of the candidates that fit the cap, the smallest; null when none does. */
export function smallestWithin<T extends { size: number }>(
  candidates: readonly (T | null)[],
  cap = MAX_DOCUMENT_BYTES,
): T | null {
  let best: T | null = null;
  for (const c of candidates) if (c && c.size <= cap && (!best || c.size < best.size)) best = c;
  return best;
}

export async function prepareFile(
  file: File,
  allowed: readonly DocumentMime[],
  profile: ImageProfile,
): Promise<Prepared> {
  const mime = targetMime(file.type, allowed);
  if (!mime) return { ok: false, reason: "wrong_type" };
  if (mime === "application/pdf") {
    return file.size <= MAX_DOCUMENT_BYTES
      ? { ok: true, file, mime, size: file.size }
      : { ok: false, reason: "too_large" };
  }
  const stripped = await strippedOriginal(file);
  let probe: ImageBitmap;
  try {
    probe = await createImageBitmap(file);
  } catch {
    return { ok: false, reason: "unsupported" };
  }
  const width = probe.width;
  const height = probe.height;
  probe.close();

  if (profile === "evidence") {
    // The original, pixel for pixel, whenever it can be stored as is.
    if (stripped && stripped.mime === mime && stripped.size <= MAX_DOCUMENT_BYTES)
      return { ok: true, ...stripped };
    for (const step of EVIDENCE_STEPS) {
      const out = await encode(file, fitWithin(width, height, step.side), mime, step.quality);
      if (out && out.size <= MAX_DOCUMENT_BYTES) return { ok: true, ...out };
    }
    return { ok: false, reason: "too_large" };
  }

  if (profile === "photo") {
    if (mime !== "image/jpeg" && mime !== "image/png") return { ok: false, reason: "wrong_type" };
    const box = fitWithin(width, height, PHOTO_MAX_SIDE);
    const original =
      stripped && stripped.mime === "image/jpeg" && Math.max(width, height) <= PHOTO_MAX_SIDE
        ? stripped
        : null;
    for (const quality of PHOTO_QUALITIES) {
      const out = await encode(file, box, "image/jpeg", quality);
      const best = smallestWithin([out, original], PHOTO_MAX_BYTES);
      if (best) return { ok: true, ...best };
    }
    return { ok: false, reason: "too_large" };
  }

  // Display: small and fast. A PNG stays PNG only if it truly uses transparency.
  const size = fitWithin(width, height, DISPLAY_MAX_SIDE);
  const outMime =
    mime === "image/png" && allowed.includes("image/jpeg") && !(await hasTransparency(file, size))
      ? "image/jpeg"
      : mime;
  const encoded = await encode(file, size, outMime, DISPLAY_QUALITY);
  const keepOriginal =
    stripped && stripped.mime === mime && Math.max(width, height) <= DISPLAY_MAX_SIDE
      ? stripped
      : null;
  const best = smallestWithin([encoded, keepOriginal]);
  return best
    ? { ok: true, ...best }
    : { ok: false, reason: encoded ? "too_large" : "unsupported" };
}

type Out = { file: Blob; mime: DocumentMime; size: number };

/** The upload unchanged except for its metadata, when it is a JPEG/PNG we can parse. */
async function strippedOriginal(file: File): Promise<Out | null> {
  if (file.type !== "image/jpeg" && file.type !== "image/png") return null;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const clean = file.type === "image/jpeg" ? stripJpegMetadata(bytes) : stripPngMetadata(bytes);
    if (!clean) return null;
    const blob = new Blob([clean as Uint8Array<ArrayBuffer>], { type: file.type });
    return { file: blob, mime: file.type, size: blob.size };
  } catch {
    return null;
  }
}

async function encode(
  file: File,
  size: { width: number; height: number },
  mime: DocumentMime,
  quality: number,
): Promise<Out | null> {
  try {
    const bitmap = await createImageBitmap(file, {
      resizeWidth: size.width,
      resizeHeight: size.height,
      resizeQuality: "high",
    });
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    if (mime === "image/jpeg") {
      // JPEG has no transparency: paint white first so transparent areas don't turn black.
      context.fillStyle = "white";
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, mime, mime === "image/jpeg" ? quality : undefined),
    );
    return blob ? { file: blob, mime, size: blob.size } : null;
  } catch {
    return null;
  }
}

/** True when any pixel is not fully opaque (checked on a small copy: cheap, and enough to tell). */
async function hasTransparency(
  file: File,
  size: { width: number; height: number },
): Promise<boolean> {
  try {
    const small = fitWithin(size.width, size.height, 256);
    const bitmap = await createImageBitmap(file, {
      resizeWidth: small.width,
      resizeHeight: small.height,
    });
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return true;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 255) < 255) return true;
    return false;
  } catch {
    return true; // when unsure, keep PNG (never lose transparency)
  }
}
