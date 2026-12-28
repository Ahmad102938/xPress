import { cn } from "@acurexpress/ui";

/**
 * UI-R1 (docs/specs/partner-ui-r1-doctor-profile.md §6): the page content grid. One column on phones and tablets,
 * 12 columns from 1024px, 24px gaps. Children pick their span with `lg:col-span-*`.
 */
export function ContentGrid({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("grid grid-cols-1 gap-3.5 md:gap-6 lg:grid-cols-12", className)}>
      {children}
    </div>
  );
}
