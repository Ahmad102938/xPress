import { showDevDiagnostics } from "@acurexpress/core";
import { FeedbackProvider } from "@acurexpress/ui";
import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_Devanagari } from "next/font/google";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { routing } from "@/i18n/routing";
import "@/styles/globals.css";
import { PatientAuthErrorText } from "@/features/auth/components/auth-error-text";

// "optional": if Inter is not ready at first paint the size-adjusted fallback stays for that view,
// so text never re-renders late (keeps LCP at first paint and CLS at 0 on slow mobile networks).
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "optional",
});

// Hindi glyphs. Only attached on Hindi pages: on English pages the single "हिन्दी" label in the
// language switcher uses the system Devanagari font instead of downloading ~200 KB of web font.
const devanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  variable: "--font-devanagari",
  display: "swap",
  preload: false,
});

/** Only these namespaces are sent to the browser (client components). Keeps the payload small. */
const CLIENT_NAMESPACES = [
  // Shared toasts, error dialog and error states (@acurexpress/ui feedback)
  "feedback",
  "hero",
  "search",
  "header",
  "nav",
  "auth",
  // Shared sign-in components (@acurexpress/ui/auth, docs/specs/partner-t5-screens.md §6)
  "authUi",
  "account",
  "location",
  // Signed-in experience (docs/specs/signed-in-home.md item 82)
  "signedIn",
  "family",
  "profile",
  "security",
  "reverify",
  "idle",
  "patientHome",
  "errors",
  // L1 public directory (docs/specs/listing-l1-public-directory.md §6): results, map, Registered label
  "directory",
  "badges",
  // BP0a T0: SectionHeader ("See all") renders inside the client directory Home rows (home-row.tsx).
  "common",
  // C7a booking (docs/specs/clinic-c7a-at-clinic-booking.md): the booking form and the appointment list
  "booking",
  "appointments",
  // OF1 (docs/specs/offers-of1-discounts.md): price lines, the offer at the check step, offers on Home
  "offers",
  // VID1 (docs/specs/consult-video-livekit.md): the consultation page and the shared call screen
  "consultation",
  "videoCall",
] as const;

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LayoutProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as "en", namespace: "metadata" });
  return {
    title: { default: t("title"), template: "%s | A-CureXpress" },
    description: t("description"),
  };
}

export const viewport: Viewport = {
  themeColor: "#155DFC",
};

export default async function LocaleLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const messages = await getMessages();
  const clientMessages = Object.fromEntries(
    CLIENT_NAMESPACES.map((namespace) => [namespace, messages[namespace]]),
  );

  return (
    // suppressHydrationWarning: an inline script may add data-emergency-dismissed before hydration.
    <html
      suppressHydrationWarning
      lang={locale}
      className={locale === "hi" ? `${inter.variable} ${devanagari.variable}` : inter.variable}
    >
      <body className="min-h-dvh">
        <NextIntlClientProvider locale={locale} messages={clientMessages} timeZone="Asia/Kolkata">
          <FeedbackProvider showDevDetails={showDevDiagnostics()}>
            <PatientAuthErrorText>{children}</PatientAuthErrorText>
          </FeedbackProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
