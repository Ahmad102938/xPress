import {
  directoryDoctorPhoto,
  directoryPhotoAllowed,
  DOCTOR_REFERENCE,
} from "@acurexpress/db/directory";

/**
 * DP2 (docs/specs/doctor-dp1-profile-details.md §13): the HCQ-approved photo of a listed doctor. Same rules as the clinic
 * photo route: its limiter (429, or 503 when the limiter is down), bytes from the private bucket, never a redirect, and a
 * private 60-second cache, so a removed photo stops showing within about a minute.
 */
const notFound = () =>
  new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(
  request: Request,
  { params }: { params: Promise<{ reference: string }> },
): Promise<Response> {
  const { reference } = await params;
  if (!DOCTOR_REFERENCE.test(reference)) return notFound();
  const allowed = await directoryPhotoAllowed(request.headers);
  if (allowed === "error") return new Response(null, { status: 503 });
  if (!allowed) return new Response(null, { status: 429, headers: { "Retry-After": "60" } });
  const photo = await directoryDoctorPhoto(reference);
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
