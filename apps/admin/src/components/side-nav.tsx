"use client";

import { useId } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  CalendarClock,
  MapPinned,
  Building2,
  ChevronRight,
  ClipboardList,
  FileClock,
  LayoutDashboard,
  MessageSquareText,
  Pill,
  ShieldCheck,
  Stethoscope,
  Users,
  Banknote,
  TicketPercent,
  Video,
} from "lucide-react";
import { cn } from "@acurexpress/ui";
import { isCurrentPath, navGroupsFor, type NavKey } from "@/config/nav";

export const NAV_ICONS: Record<NavKey, typeof Users> = {
  dashboard: LayoutDashboard,
  queueShop: Pill,
  queueClinic: Building2,
  queueDoctor: Stethoscope,
  staff: Users,
  roles: ShieldCheck,
  audit: FileClock,
  listings: MapPinned,
  appointments: CalendarClock,
  settlements: Banknote,
  reviews: MessageSquareText,
  offers: TicketPercent,
  consultations: Video,
};

/**
 * The grouped navigation on the deep-blue surfaces (desktop sidebar and the phone drawer). Only the
 * items the caller's permissions allow; empty sections are left out. The current page carries
 * aria-current plus a light bar and bolder surface, never colour alone.
 */
export function SideNav({
  permissions,
  onNavigate,
  size = "md",
}: {
  permissions: readonly string[];
  onNavigate?: () => void;
  size?: "md" | "lg";
}) {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const groups = navGroupsFor(permissions);
  const uid = useId();
  return (
    <nav aria-label={t("label")}>
      {groups.map(({ group, items }) => (
        <div key={group} className="mt-5 first:mt-0">
          <p
            id={`${uid}-${group}`}
            className="px-3 text-xs font-bold tracking-[0.12em] text-sky-200 uppercase lg:text-[11px]"
          >
            {t(`sections.${group}`)}
          </p>
          <ul aria-labelledby={`${uid}-${group}`} className="mt-1.5 space-y-0.5">
            {items.map((item) => {
              const Icon = NAV_ICONS[item.key] ?? ClipboardList;
              const current = isCurrentPath(pathname, item.href);
              return (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={current ? "page" : undefined}
                    className={cn(
                      "group relative flex min-h-11 items-center gap-3 rounded-lg px-3 font-semibold text-white/90 hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none",
                      size === "lg" ? "text-base" : "text-sm",
                      current &&
                        "bg-white/15 text-white before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-sky-300",
                    )}
                  >
                    <Icon aria-hidden="true" className={size === "lg" ? "size-5" : "size-[18px]"} />
                    <span className="flex-1">{t(item.key)}</span>
                    {size === "lg" && (
                      <ChevronRight
                        aria-hidden="true"
                        className="size-4 text-white/60 group-hover:text-white"
                      />
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
