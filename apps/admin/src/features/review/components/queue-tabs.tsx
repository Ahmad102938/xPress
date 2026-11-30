import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { QUEUE_VIEWS, type QueueSummaryRow, type QueueView } from "../data";

/** View tabs as links (keep the search). The current tab carries aria-current and a bar. */
export async function QueueTabs({
  slug,
  view,
  q,
  summary,
}: {
  slug: string;
  view: QueueView;
  q: string | null;
  summary: QueueSummaryRow[];
}) {
  const t = await getTranslations("review");
  const counts = new Map(summary.map((row) => [row.view_name, row.app_count]));
  return (
    <nav aria-label={t("queue.tabsLabel")} className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1 border-b border-line">
        {QUEUE_VIEWS.map((key) => {
          const current = key === view;
          const params = new URLSearchParams({ view: key, ...(q ? { q } : {}) });
          return (
            <li key={key}>
              <Link
                href={`/queues/${slug}?${params.toString()}`}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "relative inline-flex min-h-11 items-center gap-2 rounded-t-lg px-3 text-sm font-semibold text-body hover:bg-tint-blue-soft hover:text-ink focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
                  current &&
                    "text-brand-blue after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-brand-blue",
                )}
              >
                {t(`views.${key}`)}
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs tabular-nums",
                    current ? "bg-tint-blue text-deep-blue" : "bg-page text-body",
                  )}
                >
                  {counts.get(key) ?? 0}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
