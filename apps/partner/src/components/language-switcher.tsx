"use client";

import { useLocale, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { Link, usePathname } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";

const labels: Record<Locale, string> = { en: "EN", hi: "हिंदी" };

/** EN / हिंदी. Keeps the current page and switches only the locale prefix. */
export function LanguageSwitcher({ className }: { className?: string }) {
  const t = useTranslations("header");
  const locale = useLocale();
  const pathname = usePathname();
  return (
    <nav aria-label={t("languageLabel")} className={cn("flex items-center", className)}>
      <ul className="flex items-center">
        {routing.locales.map((code, i) => (
          <li key={code} className="flex items-center">
            {i > 0 && (
              <span aria-hidden="true" className="text-line">
                |
              </span>
            )}
            <Link
              href={pathname}
              locale={code}
              lang={code}
              aria-current={code === locale ? "true" : undefined}
              className={cn(
                "inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-1.5 text-sm",
                code === locale
                  ? "font-bold text-brand-blue underline underline-offset-4"
                  : "text-body hover:text-brand-blue",
              )}
            >
              {labels[code]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
