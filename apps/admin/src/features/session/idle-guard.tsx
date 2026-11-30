"use client";

import { useEffect } from "react";
import { signOut } from "@/features/auth/actions";
import { hardNavigate } from "@/lib/hard-navigate";

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "scroll", "touchstart"] as const;

/**
 * Idle sign-out for staff (docs/specs/admin-foundation.md Q2): after `timeoutMinutes` without
 * activity (app_settings.staff_idle_timeout_minutes) the staff member is signed out. A client
 * convenience: the database enforces the maximum session length on every call.
 */
export function IdleGuard({ timeoutMinutes }: { timeoutMinutes: number }) {
  useEffect(() => {
    const timeoutMs = Math.max(1, timeoutMinutes) * 60_000;
    let timer = window.setTimeout(expire, timeoutMs);
    function expire() {
      void signOut().finally(() => hardNavigate("/login"));
    }
    function onActivity() {
      window.clearTimeout(timer);
      timer = window.setTimeout(expire, timeoutMs);
    }
    for (const name of ACTIVITY_EVENTS)
      window.addEventListener(name, onActivity, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, onActivity);
    };
  }, [timeoutMinutes]);
  return null;
}
