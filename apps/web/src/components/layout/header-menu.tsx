"use client";

import { useState } from "react";
import { MapPin, Menu, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn, Sheet, SheetContent, SheetTitle, SheetTrigger } from "@acurexpress/ui";
import type { HeaderMenuItem } from "@/config/header-menu";
import { useOptionalAuth } from "@/features/auth/components/auth-provider";
import { locationLabel, useLocation } from "@/features/location/location-provider";
import { Link, usePathname } from "@/i18n/navigation";
import { LanguageSwitcher } from "./language-switcher";

/** DP2: the menu under the header on wide screens. Phones have the bottom menu instead. */
export function HeaderMenuRow({ items }: { items: HeaderMenuItem[] }) {
  const t = useTranslations("header");
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label={t("primaryNav")} className="hidden border-t border-line md:block">
      <ul className="mx-auto flex max-w-7xl gap-1 px-2 lg:px-1">
        {items.map(({ key, href }) => {
          const current = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={key}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center border-b-2 px-2 text-sm focus-visible:-outline-offset-2 lg:px-3",
                  current
                    ? "border-brand-blue font-semibold text-brand-blue"
                    : "border-transparent font-medium text-body hover:text-brand-blue",
                )}
              >
                {t(`menu.${key}`)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

const icon =
  "inline-flex size-11 cursor-pointer items-center justify-center rounded-md text-ink hover:bg-tint-blue";

/** DP2: phones on a doctor's page: search and a menu that holds the pages, the location, the language and sign-in. */
export function HeaderPhoneActions({ items }: { items: HeaderMenuItem[] }) {
  const t = useTranslations("header");
  const tLocation = useTranslations("location");
  const { location, open: openLocation } = useLocation();
  const state = useOptionalAuth()?.session?.state;
  const [open, setOpen] = useState(false);
  const row = "flex min-h-12 w-full items-center text-left text-base font-medium text-ink";
  return (
    <div className="order-3 ml-auto hidden items-center max-md:group-data-compact/header:flex">
      <Link href="/doctors" aria-label={t("searchDoctors")} className={icon}>
        <Search aria-hidden="true" className="size-6" />
      </Link>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger aria-label={t("openMenu")} className={cn(icon, "-mr-2")}>
          <Menu aria-hidden="true" className="size-6" />
        </SheetTrigger>
        <SheetContent
          closeLabel={t("closeMenu")}
          aria-describedby={undefined}
          className="h-auto max-h-[90dvh] gap-3 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
        >
          <SheetTitle>{t("menuTitle")}</SheetTitle>
          <nav aria-label={t("primaryNav")}>
            <ul className="divide-y divide-line">
              {items.map(({ key, href }) => (
                <li key={key}>
                  <Link href={href} onClick={() => setOpen(false)} className={row}>
                    {t(`menu.${key}`)}
                  </Link>
                </li>
              ))}
              {state === "signed_in" && (
                <li>
                  <Link href="/account" onClick={() => setOpen(false)} className={row}>
                    {t("account")}
                  </Link>
                </li>
              )}
            </ul>
          </nav>
          <div className="grid gap-1 border-t border-line pt-2">
            <button
              type="button"
              className={cn(row, "cursor-pointer gap-2")}
              onClick={() => {
                setOpen(false);
                openLocation();
              }}
            >
              <MapPin aria-hidden="true" className="size-5 shrink-0 text-brand-blue" />
              <span className="min-w-0">
                <span className="block text-[13px] leading-4 font-normal text-body">
                  {tLocation("title")}
                </span>{" "}
                <span className="block truncate">{locationLabel(location)}</span>
                <span className="sr-only">, {tLocation("change")}</span>
              </span>
            </button>
            <div className="flex min-h-12 items-center justify-between text-base font-medium text-ink">
              <span aria-hidden="true">{t("language")}</span>
              <LanguageSwitcher />
            </div>
          </div>
          {state !== "signed_in" && state !== "unavailable" && (
            <Button asChild className="min-h-12">
              <Link href="/login" onClick={() => setOpen(false)}>
                {t("login")}
              </Link>
            </Button>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
