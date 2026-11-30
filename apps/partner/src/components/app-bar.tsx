import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Logo } from "@acurexpress/ui";
import { partnerGate } from "@/features/gate/gate";
import { Link } from "@/i18n/navigation";
import { AccountMenu } from "./account-menu";
import { LanguageSwitcher } from "./language-switcher";

/** Slim bar for signed-in partner pages: logo, Help, language, avatar menu with Sign out. */
export async function AppBar() {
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
          <Link
            href="/#faq"
            className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold text-brand-blue hover:bg-tint-blue"
          >
            {t("help")}
          </Link>
          <LanguageSwitcher />
          <Suspense>
            <Account />
          </Suspense>
        </div>
      </div>
    </header>
  );
}

async function Account() {
  const gate = await partnerGate();
  if (gate.kind !== "signed_in") return null;
  const name =
    typeof gate.user.user_metadata?.full_name === "string" ? gate.user.user_metadata.full_name : "";
  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part: string) => Array.from(part)[0] ?? "")
    .join("")
    .toUpperCase();
  return <AccountMenu initials={initials} />;
}
