import type { LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";

/** "Soon" pill and row (D7): visible, dimmed, not clickable. */
export function SoonPill({ className }: { className?: string }) {
  const t = useTranslations("portal");
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full bg-page px-2 py-0.5 text-xs font-semibold text-body ring-1 ring-line",
        className,
      )}
    >
      {t("soon")}
    </span>
  );
}

export function SoonRow({
  label,
  description,
  icon: Icon,
  className,
}: {
  label: string;
  description?: string;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <div
      aria-disabled="true"
      className={cn("flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 opacity-70", className)}
    >
      {Icon && <Icon aria-hidden="true" className="size-5 shrink-0 text-body" />}
      <div className="min-w-0 flex-1">
        <p className="font-medium text-ink">{label}</p>
        {description && <p className="text-sm text-body">{description}</p>}
      </div>
      <SoonPill />
    </div>
  );
}
