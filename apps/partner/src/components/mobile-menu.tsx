"use client";

import { useState } from "react";
import {
  ArrowRight,
  ChevronRight,
  CircleHelp,
  ListChecks,
  Menu,
  ShieldCheck,
  Store,
  Workflow,
  X,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  cn,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@acurexpress/ui";
import { Link, usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

const SECTIONS = [
  { key: "who", href: "/#who", icon: Store },
  { key: "how", href: "/#how", icon: Workflow },
  { key: "need", href: "/#need", icon: ListChecks },
  { key: "faq", href: "/#faq", icon: CircleHelp },
] as const;

/** Phone menu (below md): page sections, language, Register and Login. A modal dialog. */
export function MobileMenu() {
  const t = useTranslations("header");
  const locale = useLocale();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        aria-label={t("openMenu")}
        className="inline-flex size-11 items-center justify-center rounded-xl bg-tint-blue text-deep-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none md:hidden"
      >
        <Menu aria-hidden="true" className="size-6" />
      </SheetTrigger>
      <SheetContent
        closeLabel={t("closeMenu")}
        hideClose
        className="top-0! right-0! bottom-0! left-0! h-dvh! w-full! max-w-none! rounded-none! md:hidden"
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <SheetTitle className="text-lg font-bold">{t("menu")}</SheetTitle>
          <SheetClose
            aria-label={t("closeMenu")}
            className="inline-flex size-11 items-center justify-center rounded-full bg-tint-blue text-deep-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
          >
            <X aria-hidden="true" className="size-6" />
          </SheetClose>
        </div>
        <SheetDescription className="sr-only">{t("logoLabel")}</SheetDescription>
        <nav aria-label={t("menu")} className="px-4 pt-3">
          <ul className="space-y-1">
            {SECTIONS.map(({ key, href, icon: Icon }) => (
              <li key={key}>
                <Link
                  href={href}
                  onClick={close}
                  className="flex min-h-14 items-center gap-4 rounded-xl px-2 text-lg font-semibold text-ink hover:bg-tint-blue-soft focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                >
                  <span
                    aria-hidden="true"
                    className="inline-flex size-11 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
                  >
                    <Icon className="size-5" />
                  </span>
                  <span className="flex-1">{t(`nav.${key}`)}</span>
                  <ChevronRight aria-hidden="true" className="size-5 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="mx-4 mt-3 flex items-center justify-between gap-3 border-t border-line pt-3 md:mt-4 md:pt-4">
          <p className="font-semibold text-ink">{t("language")}</p>
          <ul className="flex rounded-full bg-tint-blue p-1" aria-label={t("languageLabel")}>
            {routing.locales.map((code) => (
              <li key={code}>
                <Link
                  href={pathname}
                  locale={code}
                  lang={code}
                  onClick={close}
                  aria-current={code === locale ? "true" : undefined}
                  className={cn(
                    "inline-flex min-h-10 min-w-20 items-center justify-center rounded-full px-3 text-sm font-semibold",
                    code === locale ? "bg-deep-blue text-white" : "text-deep-blue",
                  )}
                >
                  {code === "en" ? t("english") : t("hindi")}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-auto space-y-3 px-4 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:pt-6">
          <Link
            href="/signup"
            onClick={close}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-deep-blue font-semibold text-white focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            {t("register")}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
          <Link
            href="/login"
            onClick={close}
            className="flex min-h-12 items-center justify-center rounded-xl border border-line font-semibold text-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
          >
            {t("login")}
          </Link>
          <p className="inline-flex w-full items-center justify-center gap-1.5 pt-2 text-sm text-body">
            <ShieldCheck aria-hidden="true" className="size-4 text-green-ink" />
            {t("reviewedNote")}
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
