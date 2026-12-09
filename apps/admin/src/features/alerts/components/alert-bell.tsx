import Link from "next/link";
import { Bell } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { bellNumber } from "../format";

/**
 * The alerts bell (§5.1): an icon and, when there is new work, a number ("9+" above nine). The accessible
 * name always states the count, so the number is never the only signal.
 */
export function AlertBell({ fresh, className }: { fresh: number | null; className?: string }) {
  const t = useTranslations("alerts");
  const number = fresh === null ? null : bellNumber(fresh);
  return (
    <Link
      href="/alerts"
      aria-label={fresh ? t("bell", { count: fresh }) : t("bellNone")}
      className={cn(
        "relative inline-flex size-11 items-center justify-center rounded-lg text-ink hover:bg-tint-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
        className,
      )}
    >
      <Bell aria-hidden="true" className="size-5" />
      {number && (
        <span
          aria-hidden="true"
          className="absolute top-1 right-1 inline-flex min-w-5 items-center justify-center rounded-full bg-brand-blue px-1 text-[11px] leading-5 font-bold text-white tabular-nums"
        >
          {number}
        </span>
      )}
    </Link>
  );
}
