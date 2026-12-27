import { FlaskConical } from "lucide-react";
import { useTranslations } from "next-intl";

/** Persistent, non-dismissible strip in sample mode (spec §9.3). */
export function SampleDataStrip() {
  const t = useTranslations("portal.shell");
  return (
    <p className="flex items-center justify-center gap-2 border-b border-warning-line bg-warning-bg px-4 py-1.5 text-center text-[13px] font-medium text-warning-ink">
      <FlaskConical aria-hidden="true" className="size-3.5 shrink-0" />
      {t("sampleStrip")}
    </p>
  );
}

export function IllustrativeCaption({ className }: { className?: string }) {
  const t = useTranslations("portal.shell");
  return <p className={className ?? "text-xs text-body italic"}>{t("illustrative")}</p>;
}
