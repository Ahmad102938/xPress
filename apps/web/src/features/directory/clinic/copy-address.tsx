"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";

/** Copies the clinic's address; the result is announced. */
export function CopyAddress({ address }: { address: string }) {
  const t = useTranslations("directory.clinic");
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost"
      title={t("copyAddress")}
      className="size-11 shrink-0 p-0 text-brand-blue"
      onClick={() => {
        void navigator.clipboard?.writeText(address).then(
          () => setCopied(true),
          () => setCopied(false),
        );
      }}
    >
      {copied ? (
        <Check aria-hidden="true" className="text-green-ink" />
      ) : (
        <Copy aria-hidden="true" />
      )}
      <span aria-live="polite" className="sr-only">
        {copied ? t("copied") : t("copyAddress")}
      </span>
    </Button>
  );
}
