"use client";

import { useTranslations } from "next-intl";
import { ErrorState } from "@acurexpress/ui";

/** Error boundary for staff pages: Retry; technical details only outside production. */
export default function StaffError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("errors");
  return (
    <div className="px-4 py-7 md:py-12">
      <ErrorState
        title={t("loadTitle")}
        body={t("loadBody")}
        retryLabel={t("retry")}
        onRetry={reset}
        details={{ digest: error.digest, message: error.message }}
      />
    </div>
  );
}
