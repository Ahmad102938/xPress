import { createReadOnlyClient } from "@acurexpress/db/server";
import {
  PHOTO_IMAGE_MAX_BYTES,
  downloadLogoImage,
  logoImageResponse,
  logoNotFound,
} from "@acurexpress/db/storage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * DP1 (docs/specs/doctor-dp1-profile-details.md §13): the doctor's own approved photo as bytes, or the one waiting
 * for HCQ (?kind=pending). The database function decides access; the caller's own session reads the object, never
 * the service role. The cache is short because a removal must take effect quickly. Anything else: 404, no-store.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string }> },
): Promise<Response> {
  const { workspaceId } = await params;
  const kind = new URL(request.url).searchParams.get("kind");
  if (!UUID.test(workspaceId) || (kind !== null && kind !== "pending")) return logoNotFound();
  try {
    const supabase = await createReadOnlyClient();
    const { data, error } = await supabase.rpc("my_doctor_photo_file", {
      p_workspace: workspaceId,
      p_pending: kind === "pending",
    });
    if (error || typeof data !== "string") return logoNotFound();
    const photo = await downloadLogoImage(supabase, data, PHOTO_IMAGE_MAX_BYTES);
    return photo ? logoImageResponse(photo, "private, max-age=60") : logoNotFound();
  } catch {
    return logoNotFound();
  }
}
