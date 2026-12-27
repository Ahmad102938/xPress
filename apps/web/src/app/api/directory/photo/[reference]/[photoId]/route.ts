import {
  directoryPhoto,
  directoryPhotoAllowed,
  PHOTO_ID,
  PHOTO_REFERENCE,
} from "@acurexpress/db/directory";

/**
 * C11 (docs/specs/clinic-c11-tags-and-photos.md §6.3): one visible photo of a listed clinic. Only CLN- references and
 * photo ids (never file ids); its own per-IP limit (429), 503 when the limiter is down. Bytes from the private bucket,
 * never a redirect to storage. A private 60-second cache, so a photo HCQ hides stops showing within about a minute.
 */
const notFound = () =>
  new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(
  request: Request,
  { params }: { params: Promise<{ reference: string; photoId: string }> },
): Promise<Response> {
  const { reference, photoId } = await params;
  if (!PHOTO_REFERENCE.test(reference) || !PHOTO_ID.test(photoId)) return notFound();
  const allowed = await directoryPhotoAllowed(request.headers);
  if (allowed === "error") return new Response(null, { status: 503 });
  if (!allowed) return new Response(null, { status: 429, headers: { "Retry-After": "60" } });
  const photo = await directoryPhoto(reference, photoId);
  if (!photo) return notFound();
  return new Response(photo.bytes, {
    status: 200,
    headers: {
      "Content-Type": photo.mime,
      "Content-Disposition": "inline",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=60",
    },
  });
}
