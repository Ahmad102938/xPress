import { useCallback, useEffect, useRef, useState } from "react";
import { checkMedia, type MediaCheck } from "./media";

/** Our own picture before a call. Nothing leaves the device; the camera stops when the screen goes away. */
export function useMediaCheck(onChecked?: (camera: boolean) => void) {
  const [check, setCheck] = useState<MediaCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const alive = useRef(true);
  const stream = check && typeof check === "object" ? check.stream : null;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (!stream) return;
    if (video.current) video.current.srcObject = stream;
    return () => stream.getTracks().forEach((track) => track.stop());
  }, [stream]);

  const start = useCallback(async () => {
    setBusy(true);
    const result = await checkMedia();
    // The screen went away while the browser was asking: do not leave the camera on.
    if (!alive.current) {
      if (typeof result === "object") result.stream.getTracks().forEach((track) => track.stop());
      return;
    }
    setCheck(result);
    setBusy(false);
    if (typeof result === "object") onChecked?.(result.camera);
  }, [onChecked]);

  return {
    video,
    start,
    busy,
    stream,
    camera: check !== null && typeof check === "object" && check.camera,
    problem: check === "blocked" || check === "none" ? check : null,
  };
}
