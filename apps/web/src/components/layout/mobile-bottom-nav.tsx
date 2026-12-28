"use client";

import {
  CalendarCheck,
  CircleUserRound,
  House,
  Search,
  Store,
  Stethoscope,
  Video,
  type LucideIcon,
} from "lucide-react";
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@acurexpress/ui";
import { useOptionalAuth } from "@/features/auth/components/auth-provider";

type NavKey = "home" | "doctors" | "consult" | "shops" | "account" | "findCare" | "appointments";

const publicItems: { key: NavKey; href: string; icon: LucideIcon }[] = [
  { key: "home", href: "/", icon: House },
  { key: "doctors", href: "/doctors", icon: Stethoscope },
  { key: "consult", href: "/consult", icon: Video },
  { key: "shops", href: "/shops", icon: Store },
  { key: "account", href: "/account", icon: CircleUserRound },
];

/**
 * Signed-in tabs (docs/specs/signed-in-home.md item 57; proposed §25 change). Five at most, so each has room on a
 * phone: Medicines is on Home, in the footer and in search instead (owner, 2026-12-28).
 */
const patientItems: { key: NavKey; href: string; icon: LucideIcon }[] = [
  { key: "home", href: "/", icon: House },
  { key: "findCare", href: "/doctors", icon: Search },
  { key: "appointments", href: "/appointments", icon: CalendarCheck },
  { key: "shops", href: "/shops", icon: Store },
  { key: "account", href: "/account", icon: CircleUserRound },
];

/**
 * Which tabs were last right in this browser tab. Moving between the (public) and (patient) groups mounts a new shell,
 * whose session is unknown for a moment: without this the tabs would flip each time. Set in the browser only.
 */
let lastSignedIn = false;

/**
 * Bottom tab bar on small screens only, with safe-area padding and 44px+ targets. Shops follows
 * the shop-network flag.
 * The tabs follow the person, not the page: someone signed in has the same tabs on public pages too.
 * UI-P1 D3: hidden only on the booking steps, which have their own bar (html[data-action-bar], booking/phone-bar.tsx).
 */
export function MobileBottomNav({
  showShops,
  variant = "public",
}: {
  showShops: boolean;
  variant?: "public" | "patient";
}) {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const state = useOptionalAuth()?.session?.state;
  // Private pages are only ever served to someone signed in. Elsewhere, until the session is known (or when it cannot
  // be read), keep what was last right.
  const signedIn =
    variant === "patient" ||
    (state === undefined || state === "unavailable" ? lastSignedIn : state === "signed_in");
  useEffect(() => {
    lastSignedIn = signedIn;
  }, [signedIn]);
  const items = signedIn ? patientItems : publicItems;
  const visible = items.filter((item) => item.key !== "shops" || showShops);

  return (
    <nav
      aria-label={t("bottomLabel")}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] md:hidden [html[data-action-bar]_&]:hidden"
    >
      <ul className="flex">
        {visible.map(({ key, href, icon: Icon }) => {
          const current =
            href === "/" ? pathname === "/" || pathname === "/home" : pathname.startsWith(href);
          return (
            // Equal columns: every name must fit 72 px (a fifth of a 360 px phone), so keep them short.
            <li key={key} className="min-w-0 flex-1">
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex min-h-17 flex-col items-center justify-center gap-1 px-0.5 text-center text-[13px] leading-4",
                  current ? "font-semibold text-brand-blue" : "font-medium text-body",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid h-8 w-14 place-items-center rounded-full",
                    current && "bg-tint-blue",
                  )}
                >
                  <Icon className="size-6" strokeWidth={current ? 2.25 : 1.75} />
                </span>
                <span className="max-w-full truncate">{t(key)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
