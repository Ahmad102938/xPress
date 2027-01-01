"use client";

import { useState } from "react";
import { ChevronRight, Ellipsis, Languages, LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  cn,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@acurexpress/ui";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Link } from "@/i18n/navigation";
import { bottomItems, moreItems, workspaceHref } from "@/portal/nav";
import { badgeText } from "./badge";
import { badgeCount, useActiveKey } from "./sidebar";
import type { ShellCounts, ShellWorkspace } from "./types";
import { useSignOut } from "./use-sign-out";
import { WorkspaceTile } from "./workspace-switcher";
import { workspaceTypeLabel } from "@/features/portal-shell/type-label";

/**
 * Mobile (< 768px) bottom nav: four items from the config plus More. More opens a bottom sheet
 * (radix dialog: focus trap, Escape, focus return) with the remaining items, language, Help and
 * Sign out. Every target is at least 48px tall.
 */
export function BottomNav({
  ws,
  counts,
  company,
}: {
  ws: ShellWorkspace;
  counts: ShellCounts;
  company: string;
}) {
  const t = useTranslations("portal");
  const active = useActiveKey(ws);
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);
  if (ws.restricted || ws.frontDesk) return null;
  const more = moreItems(ws.type, ws.sample);
  const moreActive = more.some((i) => i.key === active);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <nav
        aria-label={t("shell.menu")}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] md:hidden [html[data-action-bar]_&]:hidden"
      >
        <ul className="grid h-16 grid-cols-5">
          {bottomItems(ws.type).map((item) => {
            const Icon = item.icon;
            const isActive = item.key === active;
            const count = badgeCount(item, counts);
            return (
              <li key={item.key} className="min-w-0">
                <Link
                  href={workspaceHref(ws.id, item.segment)}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex h-full min-h-11 flex-col items-center justify-center gap-0.5 px-0.5 focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none focus-visible:ring-inset",
                    isActive ? "text-brand-blue" : "text-body",
                  )}
                >
                  <span
                    className={cn(
                      "relative inline-flex items-center justify-center rounded-full px-3.5 py-0.5",
                      isActive && "bg-tint-blue",
                    )}
                  >
                    <Icon
                      aria-hidden="true"
                      className="size-[22px]"
                      strokeWidth={isActive ? 2.25 : 1.75}
                    />
                    {count > 0 && (
                      <span
                        aria-hidden="true"
                        className="absolute -top-1.5 right-0.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[11px] leading-[18px] font-bold text-white ring-2 ring-panel"
                      >
                        {badgeText(count)}
                      </span>
                    )}
                  </span>
                  <span
                    className={cn(
                      "max-w-full truncate text-xs leading-tight",
                      isActive && "font-semibold",
                    )}
                  >
                    {t(`navShort.${item.key}`)}
                  </span>
                  {count > 0 && <span className="sr-only">{t("shell.badgeCount", { count })}</span>}
                </Link>
              </li>
            );
          })}
          <li className="min-w-0">
            {/* SheetTrigger: radix returns focus here when the sheet closes. */}
            <SheetTrigger
              type="button"
              className={cn(
                "flex h-full min-h-11 w-full flex-col items-center justify-center gap-0.5 focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none focus-visible:ring-inset",
                moreActive || open ? "text-brand-blue" : "text-body",
              )}
            >
              <span className="inline-flex px-3.5 py-0.5">
                <Ellipsis aria-hidden="true" className="size-[22px]" />
              </span>
              <span
                className={cn("text-xs leading-tight", (moreActive || open) && "font-semibold")}
              >
                {t("navShort.more")}
              </span>
            </SheetTrigger>
          </li>
        </ul>
      </nav>
      <SheetContent closeLabel={t("shell.close")} className="h-auto max-h-[90dvh] md:hidden">
        <div aria-hidden="true" className="mx-auto mt-2 h-1.5 w-12 shrink-0 rounded-full bg-line" />
        <div className="flex items-center gap-3 px-4 pt-3 pr-14 pb-3">
          <WorkspaceTile ws={ws} />
          <div className="min-w-0">
            <SheetTitle className="truncate text-base">{ws.name}</SheetTitle>
            <SheetDescription className="truncate">
              {workspaceTypeLabel(t, ws)} · {ws.reference}
            </SheetDescription>
          </div>
        </div>
        <ul className="border-t border-line px-2 py-2">
          {more.map((item) => {
            const Icon = item.icon;
            const isActive = item.key === active;
            return (
              <li key={item.key}>
                <Link
                  href={workspaceHref(ws.id, item.segment)}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className={cn(
                    "flex min-h-14 items-center gap-3 rounded-xl px-3 text-base focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
                    isActive
                      ? "bg-tint-blue font-semibold text-deep-blue"
                      : "text-ink hover:bg-page",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-tint-blue-soft text-brand-blue ring-1 ring-line"
                  >
                    <Icon className="size-5" />
                  </span>
                  <span className="flex-1">{t(`nav.${item.key}`)}</span>
                  <ChevronRight aria-hidden="true" className="size-5 text-body" />
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="flex min-h-14 items-center justify-between gap-3 border-t border-line px-4 md:px-5">
          <span className="flex items-center gap-2 font-medium text-ink">
            <Languages aria-hidden="true" className="size-5 text-body" />
            {t("shell.language")}
          </span>
          <LanguageSwitcher className="rounded-xl border border-line px-1.5" />
        </div>
        <div className="px-4 pt-2 pb-3 md:pb-4">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              void signOut();
            }}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-danger-bg font-semibold text-danger-ink hover:bg-danger-bg-hover focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
          >
            <LogOut aria-hidden="true" className="size-5" />
            {t("shell.signOut")}
          </button>
          <p className="mt-3 text-center text-xs text-body">© {company}</p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
