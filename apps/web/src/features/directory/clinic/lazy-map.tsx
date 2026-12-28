"use client";

import { useEffect, useRef, useState } from "react";
import { DirectoryMap, type MapPoint } from "../components/directory-map";

/**
 * UI-P1 §6: the clinic's map, started only when the visitor scrolls near it, so a page view costs no Google map
 * load until then. The box keeps its height, so nothing moves when the map appears.
 */
export function LazyMap({ point, nonce }: { point: MapPoint; nonce?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  // One stable array: DirectoryMap redraws its markers when `points` changes.
  const [points] = useState(() => [point]);
  useEffect(() => {
    const el = box.current;
    if (!el || near) return;
    const seen = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: "200px" },
    );
    seen.observe(el);
    return () => seen.disconnect();
  }, [near]);
  return (
    <div ref={box} className="h-72 overflow-hidden rounded-xl bg-tint-blue-soft md:h-80">
      {near && <DirectoryMap points={points} nonce={nonce} className="h-full rounded-xl" />}
    </div>
  );
}
