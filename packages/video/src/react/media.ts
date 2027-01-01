export type MediaCheck = { stream: MediaStream; camera: boolean } | "blocked" | "none";

/** Asks for camera and microphone; without a usable camera it tries sound only. Never throws. */
export async function checkMedia(
  devices: Pick<MediaDevices, "getUserMedia"> | undefined = globalThis.navigator?.mediaDevices,
): Promise<MediaCheck> {
  if (!devices) return "none";
  try {
    return { stream: await devices.getUserMedia({ audio: true, video: true }), camera: true };
  } catch {
    try {
      return { stream: await devices.getUserMedia({ audio: true }), camera: false };
    } catch (error) {
      return (error as { name?: string } | null)?.name === "NotAllowedError" ? "blocked" : "none";
    }
  }
}
