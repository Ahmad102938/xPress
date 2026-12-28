"use client";

import { useTranslations } from "next-intl";
import { ErrorState } from "@acurexpress/ui";

/** UI-R1 §10: the profile could not load. Same boundary as every workspace page, with the page's own title. */
export default function ClinicProfileError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("errors");
  const tP = useTranslations("portal.clinicProfile");
  return (
    <ErrorState
      className="mt-3 md:mt-4"
      title={tP("loadError")}
      body={t("loadBody")}
      retryLabel={t("retry")}
      onRetry={reset}
      details={{ digest: error.digest, message: error.message }}
    />
  );
}
