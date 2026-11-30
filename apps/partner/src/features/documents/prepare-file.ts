import { MAX_DOCUMENT_BYTES, type DocumentMime } from "@acurexpress/core";

/**
 * Client file preparation (docs/specs/partner-t5-screens.md §8, T5-4). Images are decoded with
 * createImageBitmap resizing (bounded memory), re-encoded through a canvas, which strips EXIF:
 * JPEG and HEIC become JPEG at 0.85; PNG stays PNG so a logo keeps its transparency. PDFs are not
 * changed. The 5 MB check runs on the prepared file. No library.
 */

export const MAX_IMAGE_SIDE = 2000;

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

/** Scaled size so the long side is at most MAX_IMAGE_SIDE. */
export function fitWithin(
  width: number,
  height: number,
  max = MAX_IMAGE_SIDE,
): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= max) return { width, height };
  const scale = max / long;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

export async function prepareFile(file: File, allowed: readonly DocumentMime[]): Promise<Prepared> {
  const mime = targetMime(file.type, allowed);
  if (!mime) return { ok: false, reason: "wrong_type" };
  if (mime === "application/pdf") {
    return file.size <= MAX_DOCUMENT_BYTES
      ? { ok: true, file, mime, size: file.size }
      : { ok: false, reason: "too_large" };
  }
  let bitmap: ImageBitmap;
  try {
    const probe = await createImageBitmap(file);
    const size = fitWithin(probe.width, probe.height);
    probe.close();
    bitmap = await createImageBitmap(file, {
      resizeWidth: size.width,
      resizeHeight: size.height,
      resizeQuality: "high",
    });
  } catch {
    return { ok: false, reason: "unsupported" };
  }
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  if (!context) return { ok: false, reason: "unsupported" };
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, mime, mime === "image/jpeg" ? 0.85 : undefined),
  );
  if (!blob) return { ok: false, reason: "unsupported" };
  if (blob.size > MAX_DOCUMENT_BYTES) return { ok: false, reason: "too_large" };
  return { ok: true, file: blob, mime, size: blob.size };
}
