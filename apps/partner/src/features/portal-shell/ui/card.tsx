import type { LucideIcon } from "lucide-react";
import { cn } from "@acurexpress/ui";

/** The portal panel: white, 20px radius, hairline border. Optional header with icon and action. */
export function Card({
  title,
  description,
  icon: Icon,
  action,
  id,
  className,
  bodyClassName,
  children,
  headingLevel = 2,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  icon?: LucideIcon;
  action?: React.ReactNode;
  id?: string;
  className?: string;
  bodyClassName?: string;
  children?: React.ReactNode;
  headingLevel?: 2 | 3;
}) {
  const H = headingLevel === 2 ? "h2" : "h3";
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn("panel min-w-0 scroll-mt-24 bg-panel", className)}
    >
      {(title || action) && (
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-4 pt-3 sm:px-5 sm:pt-5 md:gap-3">
          {/* Phones: the title may wrap so that a short action stays beside it. */}
          <div className="min-w-0 max-md:flex-1 max-md:basis-36">
            {title && (
              <H
                id={headingId}
                className="flex items-center gap-2 text-base font-semibold text-ink"
              >
                {Icon && (
                  <Icon aria-hidden="true" className="size-[18px] shrink-0 text-brand-blue" />
                )}
                {title}
              </H>
            )}
            {description && <p className="mt-0.5 text-[13px] text-body">{description}</p>}
          </div>
          {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
        </div>
      )}
      <div className={cn("p-4 sm:p-5", (title || action) && "pt-3 sm:pt-4", bodyClassName)}>
        {children}
      </div>
    </section>
  );
}

/** A small uppercase label above a group of cards. */
export function SectionLabel({
  children,
  aside,
}: {
  children: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-xs font-semibold tracking-wider text-body uppercase">{children}</h2>
      {aside}
    </div>
  );
}

/** A name inside text that opens the page it belongs to. */
export const nameLink =
  "rounded-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none";

export const buttonClass = {
  primary:
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm pointer-fine:min-h-10 bg-brand-blue px-4 font-semibold text-white hover:bg-deep-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
  secondary:
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm pointer-fine:min-h-10 bg-tint-blue px-4 font-semibold text-deep-blue hover:bg-tint-blue-strong focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
  outline:
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm pointer-fine:min-h-10 border border-line bg-panel px-4 font-semibold text-ink hover:bg-page focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
  danger:
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm pointer-fine:min-h-10 bg-danger-bg px-4 font-semibold text-danger-ink hover:bg-danger-bg-hover focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
  // UI-R1: a quiet text button (for example Discard beside Save).
  ghost:
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm pointer-fine:min-h-10 px-4 font-semibold text-ink hover:bg-page focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
  link: "inline-flex min-h-11 items-center gap-1 rounded-md text-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
} as const;
