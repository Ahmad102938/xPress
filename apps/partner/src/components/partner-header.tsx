import { Logo } from "@acurexpress/ui";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { LanguageSwitcher } from "./language-switcher";

/** Slim visitor header: logo, EN/हिंदी, Login, Register your business (docs/specs/partner-t5-screens.md §10). */
export async function PartnerHeader() {
  const t = await getTranslations("header");
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-panel">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-2">
        <Link
          href="/"

          className="inline-flex min-h-11 items-center gap-2 rounded-md"
        >
          <Logo className="shrink-0" />
          <span className="sr-only text-sm font-semibold text-ink sm:not-sr-only">Partners</span>
        </Link>
        <div className="flex items-center gap-1 sm:gap-3">
          <LanguageSwitcher />
          <Link
            href="/login"
            className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold text-brand-blue hover:bg-tint-blue"
          >
            {t("login")}
          </Link>
          <Link
            href="/signup"
            className="hidden min-h-11 items-center rounded-md bg-brand-blue px-4 text-sm font-semibold text-white hover:bg-deep-blue sm:inline-flex"
          >
            {t("register")}
          </Link>
        </div>
      </div>
    </header>
  );
}
