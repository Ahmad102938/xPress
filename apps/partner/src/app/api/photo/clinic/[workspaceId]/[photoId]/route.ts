import { createReadOnlyClient } from "@acurexpress/db/server";
import {
  PHOTO_IMAGE_MAX_BYTES,
  downloadLogoImage,
  logoImageResponse,
  logoNotFound,
} from "@acurexpress/db/storage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * C11 (docs/specs/clinic-c11-tags-and-photos.md §6.3): one photo of the caller's own clinic as bytes, for its
 * owner and clinic admins. The database function decides access (null for another clinic, a hidden, removed or
 * deleted photo); the caller's own session reads the object (storage policy clinic_photo_read_member), never
 * the service role. Only real images up to 2 MB are served (magic bytes), sandboxed. A photo id never changes
 * its bytes, but a hide must take effect quickly, so the cache is private and short. Anything else: 404.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; photoId: string }> },
): Promise<Response> {
  const { workspaceId, photoId } = await params;
  if (!UUID.test(workspaceId) || !UUID.test(photoId)) return logoNotFound();
  try {
    const supabase = await createReadOnlyClient();
    const { data, error } = await supabase.rpc("my_clinic_photo_file", {
      p_workspace: workspaceId,
      p_photo: photoId,
    });
    const path = (data as { path?: unknown } | null)?.path;
    if (error || typeof path !== "string") return logoNotFound();
    const photo = await downloadLogoImage(supabase, path, PHOTO_IMAGE_MAX_BYTES);
    return photo ? logoImageResponse(photo, "private, max-age=60") : logoNotFound();
  } catch {
    return logoNotFound();
  }
}
