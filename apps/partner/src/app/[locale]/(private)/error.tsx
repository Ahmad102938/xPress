"use client";

import { useTranslations } from "next-intl";
import { ErrorState } from "@acurexpress/ui";

/**
 * Shown when a page fails (for example the gate can't be read). One calm message and Retry; the
 * digest and message appear only as developer details outside production. No redirect loop.
 */
export default function PartnerError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("errors");
  return (
    <main id="main" className="px-4 py-9 md:py-16">
      <ErrorState
        title={t("loadTitle")}
        body={t("loadBody")}
        retryLabel={t("retry")}
        onRetry={reset}
        details={{ digest: error.digest, message: error.message }}
      />
    </main>
  );
}
