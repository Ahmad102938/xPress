import { connection } from "next/server";
import { setRequestLocale } from "next-intl/server";
import { AppBar } from "@/components/app-bar";
import type { Locale } from "@/i18n/routing";

/**
 * Signed-in partner area. No auth decision here: every page calls requirePartnerState() inside its
 * own <Suspense> (docs/specs/partner-t5-screens.md §4). Rendered per request (`instant = false` and
 * `connection()`), so the proxy's per-request CSP nonce reaches every script.
 */
export const instant = false;

export default async function PrivateLayout({ children, params }: LayoutProps<"/[locale]">) {
  await connection();
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <>
      <AppBar />
      <main id="main">{children}</main>
    </>
  );
}
