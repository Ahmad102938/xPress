import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";

/** The amber Staging tag (dark text on amber, never colour alone: it says "Staging"). */
export function StagingTag({ className }: { className?: string }) {
  const t = useTranslations("header");
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full bg-amber px-2.5 py-0.5 text-xs font-bold tracking-wide text-on-amber uppercase",
        className,
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-on-amber" />
      {t("staging")}
    </span>
  );
}
