"use client";

import { Bell, CircleHelp } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Link, usePathname } from "@/i18n/navigation";
import { activeItem, workspaceHref, workspaceSegment } from "@/portal/nav";
import type { ShellWorkspace } from "./types";
import { UserMenu } from "./user-menu";
import { WorkspaceTile } from "./workspace-switcher";

/**
 * Top bar: 56px from 768px (breadcrumb, EN | हिंदी, help, bell, user menu); 56px app bar below 768px
 * (business tile and name, help, bell, avatar).
 */
function Bell_({ ws, unread }: { ws: ShellWorkspace; unread: number }) {
  const t = useTranslations("portal.shell");
  const pathname = usePathname();
  const here = workspaceSegment(pathname)?.segment === "notifications";
  return (
    <Link
      href={workspaceHref(ws.id, "notifications")}
      aria-label={unread > 0 ? t("notificationsUnread", { count: unread }) : t("notifications")}
      aria-current={here ? "page" : undefined}
      className={cn(iconButton, "relative")}
    >
      <Bell aria-hidden="true" className="size-[18px]" />
      {unread > 0 && (
        <span
          aria-hidden="true"
          className="absolute -top-0.5 -right-0.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-[#b91c1c] px-1 text-[10px] leading-[18px] font-bold text-white ring-2 ring-panel"
        >
          {unread}
        </span>
      )}
    </Link>
  );
}

const iconButton =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-body hover:bg-page hover:text-ink pointer-fine:size-9 focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none";

export function TopBar({
  ws,
  unread,
  user,
}: {
  ws: ShellWorkspace;
  unread: number;
  user: { name: string; initials: string };
}) {
  const t = useTranslations("portal");
  const pathname = usePathname();
  const seg = workspaceSegment(pathname);
  const item = seg ? activeItem(ws.type, seg.segment) : null;
  const title =
    seg?.segment === "notifications" ? t("nav.notifications") : item ? t(`nav.${item.key}`) : null;
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-panel">
      {/* Mobile app bar */}
      <div className="flex h-14 items-center gap-2 px-3 md:hidden">
        <WorkspaceTile ws={ws} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm leading-tight font-bold text-ink">{ws.name}</p>
          <p className="truncate text-xs text-body">
            {t(`types.${ws.type}`)} · {ws.reference}
          </p>
        </div>
        {ws.restricted && (
          <Link
            href={workspaceHref(ws.id, "help")}
            aria-label={t("shell.help")}
            className={iconButton}
          >
            <CircleHelp aria-hidden="true" className="size-[18px]" />
          </Link>
        )}
        {!ws.restricted && <Bell_ ws={ws} unread={unread} />}
        <UserMenu name={user.name} initials={user.initials} compact />
      </div>
      {/* Tablet and desktop */}
      <div className="hidden h-14 items-center gap-1.5 px-6 md:flex xl:px-8">
        <nav aria-label={t("shell.breadcrumb")} className="min-w-0 flex-1">
          <ol className="flex min-w-0 items-center gap-2 text-sm">
            <li className="shrink-0 font-semibold text-ink">{t("shell.root")}</li>
            {title && (
              <>
                <li aria-hidden="true" className="text-body">
                  /
                </li>
                <li aria-current="page" className="truncate text-body">
                  {title}
                </li>
              </>
            )}
          </ol>
        </nav>
        <LanguageSwitcher className="mr-1" />
        <Link
          href={workspaceHref(ws.id, "help")}
          aria-label={t("shell.help")}
          className={iconButton}
        >
          <CircleHelp aria-hidden="true" className="size-[18px]" />
        </Link>
        {!ws.restricted && <Bell_ ws={ws} unread={unread} />}
        <span aria-hidden="true" className="mx-1.5 h-6 w-px bg-line" />
        <UserMenu name={user.name} initials={user.initials} />
      </div>
    </header>
  );
}
