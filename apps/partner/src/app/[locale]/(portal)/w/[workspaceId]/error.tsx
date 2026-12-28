"use client";

import { useTranslations } from "next-intl";
import { ErrorState } from "@acurexpress/ui";

/** Error boundary for every workspace page, inside the shell: Retry, never a redirect loop. */
export default function WorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("errors");
  return (
    <ErrorState
      className="mt-3 md:mt-4"
      title={t("loadTitle")}
      body={t("loadBody")}
      retryLabel={t("retry")}
      onRetry={reset}
      details={{ digest: error.digest, message: error.message }}
    />
  );
}
