"use client";

import { useTranslations } from "next-intl";
import { ErrorState } from "@acurexpress/ui";

/**
 * Error boundary for the signed-in area (docs/specs/signed-in-home.md item 33). Next hides server
 * error details in production, so this never tells error types apart: one calm message and Retry.
 * The digest and message show only as developer details outside production.
 */
export default function PatientError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("errors");
  return (
    <div className="mx-auto max-w-3xl px-4 py-7 md:py-12">
      <ErrorState
        title={t("title")}
        body={t("body")}
        retryLabel={t("retry")}
        onRetry={reset}
        details={{ digest: error.digest, message: error.message }}
      />
    </div>
  );
}
