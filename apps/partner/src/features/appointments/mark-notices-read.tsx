"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "@/i18n/navigation";
import { markAppointmentNoticesRead } from "./actions";

/**
 * C7c §6.3: mounted only when the visit has unread notices for the caller. Runs once after the page is shown
 * (the ref guards development's double effect), then refreshes so the bell and the menu badges drop.
 */
export function MarkNoticesRead({ workspaceId, ids }: { workspaceId: string; ids: string[] }) {
  const router = useRouter();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || ids.length === 0) return;
    done.current = true;
    void markAppointmentNoticesRead({ workspaceId, ids }).then((r) => {
      if (r.ok) router.refresh();
    });
  }, [workspaceId, ids, router]);
  return null;
}
