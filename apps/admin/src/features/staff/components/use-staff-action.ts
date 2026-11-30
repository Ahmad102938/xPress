"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { StaffActionResult } from "../actions";
import type { StaffErrorKey } from "../errors";
import { hardNavigate } from "@/lib/hard-navigate";

/**
 * Runs one staff action. `reauth_required` goes to /reverify and back; other errors become a
 * sentence; success refreshes the server-rendered page.
 */
export function useStaffAction(reasonMinChars = 10) {
  const t = useTranslations("errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const message = (key: StaffErrorKey) =>
    key === "reason_required" ? t("reason_required", { min: reasonMinChars }) : t(key);

  function run(
    task: () => Promise<StaffActionResult>,
    onDone?: (result: StaffActionResult) => void,
  ) {
    start(async () => {
      setError(null);
      const result = await task();
      if (result.ok) {
        onDone?.(result);
        router.refresh();
        return;
      }
      if (result.error === "reauth_required") {
        hardNavigate(`/reverify?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      setError(message(result.error));
    });
  }

  return { run, pending, error, setError };
}
