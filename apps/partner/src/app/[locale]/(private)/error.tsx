"use client";

import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";

/** Shown when the gate can't be read (docs/specs/partner-t5-screens.md §4 rule 1). No redirect loop. */
export default function PrivateError({ reset }: { error: Error; reset: () => void }) {
  const t = useTranslations("errors");
  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <div className="panel p-6" role="alert">
        <h1 className="text-xl font-bold text-ink">{t("loadTitle")}</h1>
        <p className="mt-2 text-body">{t("loadBody")}</p>
        <Button className="mt-4 min-h-11" onClick={reset}>
          {t("retry")}
        </Button>
      </div>
    </div>
  );
}
