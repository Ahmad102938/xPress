"use client";

import { useEffect, useState, useTransition } from "react";
import { Eye, EyeOff, ShieldAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, InlineAlert } from "@acurexpress/ui";
import { revealTaxIds } from "../actions";

/**
 * Masked PAN/GSTIN with an audited Reveal (spec O2, TD5). The full values live only in this
 * component's state for this page view and are cleared on unmount or Hide.
 */
export function TaxIdsReveal({
  applicationId,
  panLast4,
  gstinLast4,
}: {
  applicationId: string;
  panLast4: string | null;
  gstinLast4: string | null;
}) {
  const t = useTranslations("review");
  const [values, setValues] = useState<{ pan: string | null; gstin: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => () => setValues(null), []);

  const masked = (last4: string | null) => (last4 ? `••••${last4}` : null);
  const reveal = () =>
    start(async () => {
      setError(null);
      const result = await revealTaxIds({ applicationId });
      if (result.ok) setValues({ pan: result.pan, gstin: result.gstin });
      else setError(t(`errors.${result.error}`));
    });

  return (
    <div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 md:gap-4">
        <div>
          <dt className="text-xs font-semibold text-body">{t("detail.fields.pan")}</dt>
          <dd
            className="mt-0.5 font-mono text-base tracking-wide break-all text-ink"
            aria-live="polite"
          >
            {(values ? values.pan : masked(panLast4)) ?? (
              <span className="font-sans text-body italic">{t("detail.notProvided")}</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-body">{t("detail.fields.gstin")}</dt>
          <dd
            className="mt-0.5 font-mono text-base tracking-wide break-all text-ink"
            aria-live="polite"
          >
            {(values ? values.gstin : masked(gstinLast4)) ?? (
              <span className="font-sans text-body italic">{t("detail.notProvided")}</span>
            )}
          </dd>
        </div>
      </dl>
      <div className="mt-3 flex flex-wrap items-center gap-3 md:mt-4">
        {values ? (
          <Button
            type="button"
            variant="outline"
            className="min-h-11 gap-2"
            onClick={() => setValues(null)}
          >
            <EyeOff aria-hidden="true" className="size-4" />
            {t("detail.hide")}
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="min-h-11 gap-2"
            disabled={pending}
            aria-busy={pending}
            onClick={reveal}
          >
            <Eye aria-hidden="true" className="size-4" />
            {pending ? t("detail.revealing") : t("detail.reveal")}
          </Button>
        )}
        <p className="inline-flex items-center gap-1.5 text-sm text-body">
          <ShieldAlert aria-hidden="true" className="size-4" />
          {t("detail.revealNote")}
        </p>
      </div>
      {error && <InlineAlert className="mt-3">{error}</InlineAlert>}
    </div>
  );
}
