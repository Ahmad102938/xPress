import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { connection } from "next/server";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { showDevDiagnostics } from "@acurexpress/core";
import { FeedbackProvider } from "@acurexpress/ui";
import { AdminAuthErrorText } from "@/features/auth/components/auth-error-text";
import "@/styles/globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "optional" });

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return {
    title: { default: t("title"), template: "%s | A-CureXpress Admin" },
    // Never indexed. Also enforced by robots.txt and the X-Robots-Tag header.
    robots: { index: false, follow: false, nocache: true },
  };
}

export const viewport: Viewport = { themeColor: "#0A2E9E" };

/**
 * Every admin page renders per request (`instant = false` + `connection()`), so the proxy's nonce
 * reaches every script and the gate can answer before streaming (403 for no access, §9.3).
 */
export const instant = false;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  await connection();
  const messages = await getMessages();
  const t = await getTranslations("header");
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-dvh bg-page text-ink">
        <NextIntlClientProvider locale="en" messages={messages} timeZone="Asia/Kolkata">
          <FeedbackProvider showDevDetails={showDevDiagnostics()}>
            <AdminAuthErrorText>
              <a
                href="#main"
                className="sr-only z-50 rounded-md bg-panel px-4 py-2 font-semibold focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
              >
                {t("skipToContent")}
              </a>
              {children}
            </AdminAuthErrorText>
          </FeedbackProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
