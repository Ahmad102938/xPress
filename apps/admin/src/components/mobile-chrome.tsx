"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Home, Inbox, Menu, Users, X } from "lucide-react";
import { cn, Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@acurexpress/ui";
import { isCurrentPath, navFor } from "@/config/nav";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import { BrandMark } from "./brand-mark";
import { SideNav } from "./side-nav";
import { StaffAvatar } from "./staff-avatar";

type Props = {
  displayName: string;
  roleLabel: string | null;
  permissions: readonly string[];
  staging: boolean;
  /** P2: the alerts bell (server-rendered), shown before the avatar. */
  bell?: React.ReactNode;
};

/**
 * Phone and tablet chrome (below lg): a top bar with the menu button, the amber Staging strip, a
 * left drawer with the full navigation, and a bottom tab bar for the most used places. The drawer
 * is a modal dialog (focus trapped, Escape closes, focus returns to the button).
 */
export function MobileChrome({ displayName, roleLabel, permissions, staging, bell }: Props) {
  const t = useTranslations("header");
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const items = navFor(permissions);
  const firstQueue = items.find((item) => item.group === "partners");
  const canSeeStaff = items.some((item) => item.key === "staff");
  const queueActive = items.some(
    (item) => item.group === "partners" && isCurrentPath(pathname, item.href),
  );

  const tabs = [
    { key: "home", href: "/", label: t("tabHome"), icon: Home, current: pathname === "/" },
    ...(firstQueue
      ? [
          {
            key: "queues",
            href: firstQueue.href,
            label: t("tabQueues"),
            icon: Inbox,
            current: queueActive,
          },
        ]
      : []),
    ...(canSeeStaff
      ? [
          {
            key: "staff",
            href: "/staff",
            label: t("tabStaff"),
            icon: Users,
            current: isCurrentPath(pathname, "/staff"),
          },
        ]
      : []),
  ];

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <div className="sticky top-0 z-30 lg:hidden">
        <header className="flex h-14 items-center gap-2 border-b border-line bg-panel px-2">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={t("openMenu")}
            aria-expanded={open}
            className="inline-flex size-11 items-center justify-center rounded-lg text-ink hover:bg-tint-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
          >
            <Menu aria-hidden="true" className="size-6" />
          </button>
          <p className="flex-1 truncate text-base font-bold text-ink">{t("product")}</p>
          {bell}
          <span className="sr-only">{t("signedInAs", { name: displayName })}</span>
          <StaffAvatar name={displayName} className="mr-1 size-9" />
        </header>
        {staging && (
          <p className="bg-amber text-center text-[13px] leading-5 font-bold tracking-[0.14em] text-on-amber uppercase">
            {t("staging")}
          </p>
        )}
      </div>

      <SheetContent
        closeLabel={t("closeMenu")}
        hideClose
        className="top-0! right-auto! bottom-0! left-0! h-dvh! w-[88vw]! max-w-sm! rounded-none! bg-deep-blue text-white md:w-96!"
      >
        <div className="flex items-center gap-3 px-4 pt-4">
          <BrandMark className="size-11" />
          <SheetTitle className="flex-1 text-lg font-bold text-white">{t("product")}</SheetTitle>
          <SheetClose
            aria-label={t("closeMenu")}
            className="inline-flex size-11 items-center justify-center rounded-lg text-white hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
          >
            <X aria-hidden="true" className="size-6" />
          </SheetClose>
        </div>
        <SheetDescription className="sr-only">{t("console")}</SheetDescription>
        <div className="mx-4 mt-4 flex items-center gap-3 rounded-xl bg-white/10 p-3">
          <StaffAvatar
            name={displayName}
            className="size-12 bg-white text-deep-blue ring-2 ring-sky-300"
          />
          <div className="min-w-0">
            <p className="truncate font-bold">{displayName}</p>
            {roleLabel && (
              <p className="mt-0.5 inline-flex rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold">
                {roleLabel}
              </p>
            )}
          </div>
        </div>
        <div className="flex-1 px-3 py-5">
          <SideNav permissions={permissions} size="lg" onNavigate={() => setOpen(false)} />
        </div>
        <div className="border-t border-white/10 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SignOutButton variant="sidebar" />
          <div className="mt-3 flex items-center justify-between gap-2 text-xs text-white/80">
            {staging ? (
              <span className="rounded-full bg-amber px-2 py-0.5 font-bold tracking-wide text-on-amber uppercase">
                {t("staging")}
              </span>
            ) : (
              <span />
            )}
            <span>{t("company")}</span>
          </div>
        </div>
      </SheetContent>

      <nav
        aria-label={t("quickNav")}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-panel/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <ul className="mx-auto flex max-w-lg">
          {tabs.map((tab) => (
            <li key={tab.key} className="flex-1">
              <Link
                href={tab.href}
                aria-current={tab.current ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-semibold text-body focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none focus-visible:ring-inset",
                  tab.current && "text-brand-blue",
                )}
              >
                <tab.icon
                  aria-hidden="true"
                  className="size-5"
                  strokeWidth={tab.current ? 2.5 : 2}
                />
                <span className={cn(tab.current && "underline decoration-2 underline-offset-4")}>
                  {tab.label}
                </span>
              </Link>
            </li>
          ))}
          <li className="flex-1">
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-expanded={open}
              className="flex min-h-14 w-full flex-col items-center justify-center gap-0.5 text-xs font-semibold text-body focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none focus-visible:ring-inset"
            >
              <Menu aria-hidden="true" className="size-5" />
              {t("tabMenu")}
            </button>
          </li>
        </ul>
      </nav>
    </Sheet>
  );
}
