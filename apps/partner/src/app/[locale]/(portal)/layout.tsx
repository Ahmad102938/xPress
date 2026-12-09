import { connection } from "next/server";
import { setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";

/**
 * The partner portal (docs/specs/partner-portal-seed1.md §7). Its own group so the onboarding AppBar
 * is not stacked on the portal shell. Rendered per request (`instant = false` and `connection()`),
 * like the (private) group, so the nonce CSP reaches every script. No auth decision here: every
 * layout and page below runs the workspace guard inside its own <Suspense>.
 */
export const instant = false;

export default async function PortalGroupLayout({ children, params }: LayoutProps<"/[locale]">) {
  await connection();
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return children;
}
