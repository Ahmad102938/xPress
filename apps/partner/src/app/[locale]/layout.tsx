import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_Devanagari } from "next/font/google";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { showDevDiagnostics } from "@acurexpress/core";
import { FeedbackProvider } from "@acurexpress/ui";
import { PartnerAuthErrorText } from "@/features/auth/components/auth-error-text";
import { CLIENT_NAMESPACES } from "@/i18n/client-namespaces";
import { routing } from "@/i18n/routing";
import "@/styles/globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "optional" });
// Hindi glyphs, attached on Hindi pages only.
const devanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  variable: "--font-devanagari",
  display: "swap",
  preload: false,
});

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LayoutProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as "en", namespace: "metadata" });
  return {
    title: { default: t("title"), template: "%s | A-CureXpress Partners" },
    description: t("description"),
    // Not indexed by default. Only the landing page opts in.
    robots: { index: false, follow: false },
  };
}

export const viewport: Viewport = { themeColor: "#155DFC" };

export default async function LocaleLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const messages = await getMessages();
  const clientMessages = Object.fromEntries(
    CLIENT_NAMESPACES.map((namespace) => [namespace, messages[namespace]]),
  );
  const t = await getTranslations("header");
  return (
    <html
      lang={locale}
      className={`${inter.variable} ${locale === "hi" ? devanagari.variable : ""}`}
    >
      <body className="min-h-dvh bg-page">
        <NextIntlClientProvider locale={locale} messages={clientMessages} timeZone="Asia/Kolkata">
          <FeedbackProvider showDevDetails={showDevDiagnostics()}>
            <PartnerAuthErrorText>
              <a
                href="#main"
                className="sr-only z-50 rounded-md bg-panel px-4 py-2 font-semibold focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
              >
                {t("skipToContent")}
              </a>
              {children}
            </PartnerAuthErrorText>
          </FeedbackProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
