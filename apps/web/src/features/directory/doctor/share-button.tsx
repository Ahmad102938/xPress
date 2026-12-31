"use client";

import { useState } from "react";
import { Check, Share2 } from "lucide-react";
import { useTranslations } from "next-intl";

/** The phone's own share sheet, else the link is copied. Shares the clean page address, never its query. */
export function ShareButton({ name }: { name: string }) {
  const t = useTranslations("directory.doctor");
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  const share = async () => {
    setResult(null);
    const url = `${window.location.origin}${window.location.pathname}`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: name, url });
        return;
      } catch (error) {
        // Closing the share sheet is not a failure.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setResult("copied");
    } catch {
      setResult("failed");
    }
  };
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={share}
        aria-label={t("share")}
        className="inline-flex size-11 cursor-pointer items-center justify-center rounded-lg border border-line bg-panel text-ink hover:border-brand-blue hover:text-brand-blue"
      >
        {result === "copied" ? (
          <Check aria-hidden="true" className="size-5 text-available" />
        ) : (
          <Share2 aria-hidden="true" className="size-5" />
        )}
      </button>
      <p
        role="status"
        className="absolute top-full right-0 z-10 mt-1 rounded-md bg-ink px-2 py-1 text-[13px] leading-4 whitespace-nowrap text-white empty:hidden"
      >
        {result === "copied" ? t("linkCopied") : result === "failed" ? t("linkFailed") : null}
      </p>
    </div>
  );
}
