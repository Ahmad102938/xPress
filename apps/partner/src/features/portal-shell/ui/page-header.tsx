import type { LucideIcon } from "lucide-react";

/** The header every portal page starts with. One h1 per page. */
export function PageHeader({
  title,
  description,
  eyebrow,
  eyebrowIcon: EyebrowIcon,
  badges,
  actions,
}: {
  title: string;
  description?: string;
  eyebrow?: string;
  eyebrowIcon?: LucideIcon;
  badges?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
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
