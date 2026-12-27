"use client";

import { useTranslations } from "next-intl";
import { cn, Logo } from "@acurexpress/ui";
import { Link, usePathname } from "@/i18n/navigation";
import { activeItem, navFor, workspaceHref, workspaceSegment, type NavItem } from "@/portal/nav";
import type { ShellCounts, ShellWorkspace } from "./types";
import { badgeText } from "./badge";
import { SidebarToggle } from "./sidebar-state";
import { WorkspaceSwitcher } from "./workspace-switcher";

/**
 * Sidebar (248px, labels) or icon rail (72px), one element, generated from the nav config. By
 * default labels show from 1280px; the Collapse / Expand button overrides that (`sb-open:` variant,
 * sidebar-state.tsx). Hidden below 768px (bottom nav instead).
 */
export function navItemsFor(ws: ShellWorkspace): readonly NavItem[] {
  const items = navFor(ws.type, ws.sample);
  // Restricted (suspended preview): no workspace tools, only Help (spec O3).
  if (ws.restricted) return items.filter((i) => i.key === "help");
  // C7b-1: front-desk staff reach Appointments and Help only.
  if (ws.frontDesk) return items.filter((i) => i.key === "clinicAppointments" || i.key === "help");
  return items;
}

export function badgeCount(item: NavItem, counts: ShellCounts): number {
  return item.badge ? counts[item.badge] : 0;
}

export function useActiveKey(ws: ShellWorkspace): string | null {
  const pathname = usePathname();
  const seg = workspaceSegment(pathname);
  if (!seg || seg.id !== ws.id) return null;
  return activeItem(ws.type, seg.segment)?.key ?? null;
}

export function Sidebar({
  ws,
  real,
  samples,
  counts,
}: {
  ws: ShellWorkspace;
  real: ShellWorkspace[];
  samples: ShellWorkspace[];
  counts: ShellCounts;
}) {
  const t = useTranslations("portal");
  const tHeader = useTranslations("header");
  const active = useActiveKey(ws);
  return (
    <aside className="sb-open:w-[248px] fixed inset-y-0 left-0 z-40 hidden w-[72px] flex-col bg-sidebar text-white md:flex">
      <div className="sb-open:justify-start sb-open:px-4 flex h-16 min-w-0 shrink-0 items-center justify-center gap-2 px-3">
        <Link
          href="/"
          aria-label={tHeader("logoLabel")}
          className="inline-flex min-h-11 shrink-0 items-center rounded-lg focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
        >
          {/* UI-R1: the light logo (mark on a white tile, white name) on one line; never squeezed. */}
          <Logo
            tone="light"
            className="gap-2"
            markClassName="h-5"
            textClassName="hidden sb-open:inline text-base"
          />
        </Link>
        <span className="sb-open:inline hidden shrink-0 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-white">
          {tHeader("partners")}
        </span>
      </div>
      <div className="sb-open:block flex justify-center px-3 pb-3">
        <span className="sb-open:block hidden w-full">
          <WorkspaceSwitcher current={ws} real={real} samples={samples} variant="card" />
        </span>
        <span className="sb-open:hidden">
          <WorkspaceSwitcher current={ws} real={real} samples={samples} variant="tile" />
        </span>
      </div>
      <nav aria-label={t("shell.menu")} className="flex-1 overflow-y-auto px-3 py-3">
        <p
          aria-hidden="true"
          className="sb-open:block mb-2 hidden px-3 text-[11px] font-semibold tracking-wider text-white/60 uppercase"
        >
          {t("shell.menu")}
        </p>
        <ul className="flex flex-col gap-1">
          {navItemsFor(ws).map((item) => {
            const Icon = item.icon;
            const isActive = item.key === active;
            const count = badgeCount(item, counts);
            return (
              <li key={item.key} className="group relative">
                <Link
                  href={workspaceHref(ws.id, item.segment)}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "sb-open:justify-start relative flex min-h-10 items-center justify-center gap-3 rounded-xl px-3 py-2 text-sm leading-snug font-medium focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none pointer-coarse:min-h-11",
                    isActive
                      ? "bg-brand-blue font-semibold text-white shadow-sm"
                      : "text-white/75 hover:bg-white/10 hover:text-white",
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    className={cn(
                      "size-[18px] shrink-0",
                      isActive ? "text-white" : "text-white/70",
                    )}
                    strokeWidth={1.75}
                  />
                  <span className="sb-open:not-sr-only sb-open:min-w-0 sb-open:flex-1 sb-open:break-words sr-only">
                    {t(`nav.${item.key}`)}
                  </span>
                  {count > 0 && (
                    <span className="sb-open:static absolute top-1 right-1 inline-flex min-w-5 items-center justify-center rounded-full bg-danger px-1.5 text-[11px] leading-5 font-bold text-white ring-2 ring-sidebar">
                      <span aria-hidden="true">{badgeText(count)}</span>
                      <span className="sr-only">{t("shell.badgeCount", { count })}</span>
                    </span>
                  )}
                </Link>
                {/* Rail tooltip (visual only; the link already has its accessible name). */}
                <span
                  aria-hidden="true"
                  className="sb-open:!hidden pointer-events-none absolute top-1/2 left-full z-50 ml-2 hidden -translate-y-1/2 rounded-md bg-ink px-2 py-1 text-xs font-medium whitespace-nowrap text-white group-focus-within:block group-hover:block"
                >
                  {t(`nav.${item.key}`)}
                </span>
              </li>
            );
          })}
        </ul>
      </nav>
      <SidebarToggle />
    </aside>
  );
}
