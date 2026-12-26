"use client";

import { Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";

/** C7c §5.1: copies the visit reference (the code patients, clinics and HCQ support all use). */
export function CopyReference({ reference }: { reference: string }) {
  const t = useTranslations("portal.appointments.detail");
  const { toast } = useFeedback();
  return (
    <button
      type="button"
      className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-brand-blue hover:bg-page focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none pointer-fine:min-h-9"
      onClick={() => {
        void navigator.clipboard
          ?.writeText(reference)
          .then(() => toast({ variant: "success", title: t("copied") }));
      }}
    >
      <Copy aria-hidden="true" className="size-4" />
      {reference}
      <span className="sr-only">: {t("copy")}</span>
    </button>
  );
}
