"use client";

import { useEffect } from "react";
import Link from "next/link";
import {
  ChevronRight,
  GitPullRequestArrow,
  Hourglass,
  Flag,
  Images,
  MessageSquareText,
  ShieldAlert,
  Store,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { waitingAge } from "@/lib/age";
import { card } from "@/lib/ui";
import { markAlertsSeen } from "../actions";
import type { AlertRow } from "../data";
import { alertHref, type AlertKind } from "../format";

const ICONS: Record<AlertKind, typeof Store> = {
  change_requested: GitPullRequestArrow,
  profile_submitted: Store,
  change_escalated: ShieldAlert,
  profile_escalated: ShieldAlert,
  clinic_photos_new: Images,
  reviews_pending: MessageSquareText,
  reviews_reported: Flag,
};

/**
 * The alert list (§5.1): newest first, each row leading to the shop page. Opening the page marks the list
 * seen after it has rendered, so this visit still shows which items were new.
 */
export function AlertList({ rows }: { rows: AlertRow[] }) {
  const t = useTranslations("alerts");
  const tKind = useTranslations("shops.kind");
  const tAge = useTranslations("age");
  useEffect(() => {
    void markAlertsSeen();
  }, []);

  if (rows.length === 0) {
    return (
      <div className={cn(card, "mt-4 p-5 text-center md:mt-6 md:p-10")}>
        <p className="text-body">{t("empty")}</p>
      </div>
    );
  }

  return (
    <ul className={cn(card, "mt-4 divide-y divide-line md:mt-6")}>
      {rows.map((row) => {
        const kind = row.kind as AlertKind;
        const Icon = ICONS[kind];
        const age = waitingAge(row.since);
        const field = row.change_kind ? tKind(row.change_kind) : "";
        return (
          <li key={`${row.kind}:${row.partner_id}:${row.ref_id ?? ""}`}>
            <Link
              href={alertHref(row)}
              className={cn(
                "flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-tint-blue-soft focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none sm:px-5",
                row.is_new && "bg-tint-blue-soft",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "inline-flex size-10 shrink-0 items-center justify-center rounded-xl",
                  kind.endsWith("_escalated")
                    ? "bg-tint-cream text-warning"
                    : "bg-tint-blue text-brand-blue",
                )}
              >
                <Icon className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                  {t(`kind.${kind}`, { field })}
                  {row.is_new && (
                    <span className="rounded-full bg-brand-blue px-2 py-0.5 text-xs font-semibold text-white">
                      {t("new")}
                    </span>
                  )}
                </span>
                <span className="block text-sm text-body">
                  {row.shop_name || "—"} ·{" "}
                  <span className="font-mono text-xs">{row.reference}</span>
                </span>
                <span className="mt-0.5 inline-flex items-center gap-1 text-xs text-body">
                  <Hourglass aria-hidden="true" className="size-3.5" />
                  {age ? t("waiting", { age: tAge(age.unit, { count: age.count }) }) : "—"}
                </span>
              </span>
              <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
