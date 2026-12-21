import { headers } from "next/headers";
import { createClient } from "@acurexpress/db/server";
import { LocationRequestCard, type LocationState } from "./components/location-request-card";

/**
 * Server wrapper (L2 §4.1): loads the caller's own pin and requests (my_location_requests accepts the
 * workspace id: the application for clinics, the shop record for shops). Renders nothing when not
 * available (sample workspaces, not yet listed, doctors).
 */
export async function LocationPanel({
  workspaceId,
  embedded = false,
}: {
  workspaceId: string;
  /** S-UI1: inside the profile's Address section (no card frame, h3 heading, read-only map). */
  embedded?: boolean;
}) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_location_requests", {
    p_application: workspaceId,
  });
  if (error || !data || typeof data !== "object") return null;
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <LocationRequestCard
      state={data as unknown as LocationState}
      nonce={nonce}
      embedded={embedded}
    />
  );
}
