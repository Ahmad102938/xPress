import type { LucideIcon } from "lucide-react";
import { cn } from "@acurexpress/ui";

/** The header every portal page starts with. One h1 per page. */
/** The space between a page header and the content right under it. */
export const headerGap = "mb-3.5 md:mb-5";

export function PageHeader({
  title,
  description,
  eyebrow,
  eyebrowIcon: EyebrowIcon,
  badges,
  actions,
  className,
}: {
  title: string;
  description?: string;
  eyebrow?: string;
  eyebrowIcon?: LucideIcon;
  badges?: React.ReactNode;
  actions?: React.ReactNode;
  /** Use headerGap where the header is not inside a spaced grid. */
  className?: string;
}) {
  return (
    <div
      className={cn("flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between", className)}
    >
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1 inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-deep-blue uppercase">
            {EyebrowIcon && <EyebrowIcon aria-hidden="true" className="size-4" />}
            {eyebrow}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">{title}</h1>
          {badges}
        </div>
        {description && <p className="mt-1 max-w-3xl text-sm text-body">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
