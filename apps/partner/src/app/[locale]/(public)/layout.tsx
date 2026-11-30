import { setRequestLocale } from "next-intl/server";
import { PartnerFooter } from "@/components/partner-footer";
import { PartnerHeader } from "@/components/partner-header";
import type { Locale } from "@/i18n/routing";

/** Visitor pages: landing (static, indexable), sign-in pages, paused, legal placeholders. */
export default async function PublicLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <>
      <PartnerHeader />
      <main id="main">{children}</main>
      <PartnerFooter />
    </>
  );
}
