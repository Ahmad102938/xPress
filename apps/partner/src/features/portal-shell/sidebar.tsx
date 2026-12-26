"use client";

import { Headset } from "lucide-react";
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
  support,
}: {
  ws: ShellWorkspace;
  real: ShellWorkspace[];
  samples: ShellWorkspace[];
  counts: ShellCounts;
  support: { email: string | null; phone: string | null };
}) {
  const t = useTranslations("portal");
  const tHeader = useTranslations("header");
  const active = useActiveKey(ws);
  return (
    <aside className="sb-open:w-[248px] fixed inset-y-0 left-0 z-40 hidden w-[72px] flex-col border-r border-line bg-panel md:flex">
      <div className="sb-open:justify-between sb-open:px-3 flex h-14 min-w-0 shrink-0 items-center justify-center gap-2 px-3">
        <Link
          href="/"
          aria-label={tHeader("logoLabel")}
          className="inline-flex min-h-11 min-w-0 shrink items-center rounded-lg focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
        >
          <Logo
            className="gap-1"
            markClassName="h-6"
            textClassName="hidden sb-open:inline truncate text-base font-extrabold text-ink"
          />
        </Link>
        <span className="sb-open:inline hidden shrink-0 rounded-full bg-tint-blue px-1.5 py-0.5 text-[10px] font-bold text-deep-blue uppercase">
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
      <nav
        aria-label={t("shell.menu")}
        className="flex-1 overflow-y-auto border-t border-line px-3 py-3"
      >
        <p
          aria-hidden="true"
          className="sb-open:block mb-1.5 hidden px-3 text-xs font-semibold tracking-wider text-body uppercase"
        >
          {t("shell.menu")}
        </p>
        <ul className="flex flex-col gap-0.5">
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
                    "sb-open:justify-start relative flex min-h-10 items-center justify-center gap-2.5 rounded-lg px-3 py-1.5 text-sm leading-snug font-medium focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none pointer-coarse:min-h-11",
                    isActive
                      ? "bg-tint-blue font-semibold text-deep-blue before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-r before:bg-brand-blue"
                      : "text-ink/85 hover:bg-page hover:text-ink",
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    className={cn(
                      "size-[18px] shrink-0",
                      isActive ? "text-brand-blue" : "text-body",
                    )}
                    strokeWidth={1.75}
                  />
                  <span className="sb-open:not-sr-only sb-open:min-w-0 sb-open:flex-1 sb-open:break-words sr-only">
                    {t(`nav.${item.key}`)}
                  </span>
                  {count > 0 && (
                    <span className="sb-open:static absolute top-1 right-1 inline-flex min-w-5 items-center justify-center rounded-full bg-[#b91c1c] px-1.5 text-[11px] leading-5 font-bold text-white">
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
      <div className="sb-open:block hidden border-t border-line p-3">
        <div className="rounded-lg bg-tint-blue-soft px-3 py-2.5 ring-1 ring-line">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-deep-blue">
            <Headset aria-hidden="true" className="size-4" />
            {t("shell.needHelp")}
          </p>
          {support.email || support.phone ? (
            <p className="mt-1 text-xs break-words text-ink">
              {[support.phone, support.email].filter(Boolean).join(" · ")}
            </p>
          ) : (
            <p className="mt-1 text-xs text-body">{t("shell.supportPending")}</p>
          )}
          <p className="mt-1 text-[11px] text-body">{t("shell.notEmergency")}</p>
        </div>
      </div>
      <SidebarToggle />
    </aside>
  );
}
