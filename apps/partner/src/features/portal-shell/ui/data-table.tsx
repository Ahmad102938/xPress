import { cn } from "@acurexpress/ui";

/**
 * Responsive table: a real <table> with a sticky header from 768px; below that each row becomes a
 * stacked card with the column header as a label. Cells are rendered by the caller.
 */
export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  className?: string;
  /** Hide the label in the stacked card (e.g. action buttons). */
  hideLabelOnMobile?: boolean;
  align?: "left" | "right";
}

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  selectedKey,
  className,
}: {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  selectedKey?: string | null;
  className?: string;
}) {
  return (
    <div className={className}>
      <div className="hidden max-h-[70vh] overflow-auto md:block">
        <table className="w-full border-separate border-spacing-0 text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 z-10 bg-tint-blue-soft">
            <tr>
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={cn(
                    "border-b border-line px-4 py-3 text-xs font-bold tracking-wide whitespace-nowrap text-body uppercase",
                    c.align === "right" && "text-right",
                  )}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const key = rowKey(row);
              return (
                <tr
                  key={key}
                  aria-selected={selectedKey === key ? true : undefined}
                  className={cn(selectedKey === key ? "bg-tint-blue" : "hover:bg-page")}
                >
                  {columns.map((c) => (
                    <td
                      key={c.key}
                      className={cn(
                        "border-b border-line px-4 py-3 align-middle",
                        c.align === "right" && "text-right",
                        c.className,
                      )}
                    >
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul aria-label={caption} className="grid gap-2.5 md:hidden">
        {rows.map((row) => {
          const key = rowKey(row);
          return (
            <li
              key={key}
              className={cn(
                "rounded-xl border border-line px-3.5 py-3",
                selectedKey === key ? "bg-tint-blue" : "bg-panel",
              )}
            >
              <dl className="grid grid-cols-2 items-end gap-x-3 gap-y-2">
                {columns.map((c) => (
                  <div
                    key={c.key}
                    className={cn(
                      "min-w-0",
                      c.hideLabelOnMobile && "flex justify-end last:odd:col-span-2",
                    )}
                  >
                    {!c.hideLabelOnMobile && (
                      <dt className="text-[13px] leading-tight text-body">{c.header}</dt>
                    )}
                    <dd className="mt-0.5 min-w-0 text-sm break-words">{c.cell(row)}</dd>
                  </div>
                ))}
              </dl>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
