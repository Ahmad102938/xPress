import { cn } from "@acurexpress/ui";

/**
 * UI-R1 (docs/specs/partner-ui-r1-doctor-profile.md §7): one card of equal status cells separated by dividers,
 * top-aligned. Four across from 1280px, 2 × 2 from 640px, stacked on phones. Reused by later dashboards.
 */
export function StatusStrip({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section
      aria-label={label}
      className="panel grid grid-cols-1 overflow-hidden bg-panel sm:grid-cols-2 xl:grid-cols-4"
    >
      {children}
    </section>
  );
}

/** One cell: a small heading and its content. Borders between cells come from the layout (2 × 2 or 4 across). */
export function StatusCell({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        // Dividers per layout: stacked (below), 2 × 2 (inner cross), 4 across (between cells).
        "flex min-w-0 flex-col gap-2 border-line p-4 md:p-5 xl:p-6 max-sm:[&:not(:last-child)]:border-b xl:[&:not(:last-child)]:border-r sm:max-xl:[&:nth-child(-n+2)]:border-b sm:max-xl:[&:nth-child(odd)]:border-r",
        className,
      )}
    >
      <h2 className="text-sm font-medium text-body">{title}</h2>
      {children}
    </div>
  );
}
