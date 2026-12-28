"use client";

import { useTranslations } from "next-intl";
import { ErrorState } from "@acurexpress/ui";

/**
 * Safety net for the public pages (Home, directory, stubs): the same calm message and Retry as the
 * signed-in area, instead of Next's bare default screen. Feature code still handles its own expected
 * failures (the directory shows its own error state); this catches the unexpected ones. Developer
 * details only outside production.
 */
export default function PublicError({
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
