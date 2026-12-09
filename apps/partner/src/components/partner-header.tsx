import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { LanguageSwitcher } from "./language-switcher";
import { MobileMenu } from "./mobile-menu";
import { PartnerBrand } from "./partner-brand";

const SECTIONS = ["who", "how", "need", "faq"] as const;

/** Visitor header (docs/specs/partner-t5-screens.md §10): brand, page sections, EN/हिंदी, Login, Register. */
export async function PartnerHeader() {
  const t = await getTranslations("header");
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-panel/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <PartnerBrand />
        <nav aria-label={t("menu")} className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {SECTIONS.map((key) => (
              <li key={key}>
                <Link
                  href={`/#${key}`}
                  className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-body hover:bg-tint-blue-soft hover:text-ink"
                >
                  {t(`nav.${key}`)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center gap-1 sm:gap-2">
          <LanguageSwitcher className="hidden md:flex" />
          <Link
            href="/login"
            className="hidden min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-brand-blue hover:bg-tint-blue md:inline-flex"
          >
            {t("login")}
          </Link>
          <Link
            href="/signup"
            className="hidden min-h-11 items-center rounded-lg bg-brand-blue px-4 text-sm font-semibold text-white hover:bg-deep-blue md:inline-flex"
          >
            {t("register")}
          </Link>
          <Link
            href="/login"
            className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-brand-blue md:hidden"
          >
            {t("login")}
          </Link>
          <MobileMenu />
        </div>
      </div>
    </header>
  );
}
