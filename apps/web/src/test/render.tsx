import { uiMessages } from "@acurexpress/ui";
import { videoMessages } from "@acurexpress/video/messages";
import { render, type RenderOptions } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { PatientAuthErrorText } from "@/features/auth/components/auth-error-text";
import en from "@/i18n/messages/en.json";
import hi from "@/i18n/messages/hi.json";

const messages = {
  en: { ...uiMessages.en, ...videoMessages.en, ...en },
  hi: { ...uiMessages.hi, ...videoMessages.hi, ...hi },
};

/** Renders with the app + shared UI messages, as components see them at runtime (English by default). */
export function renderWithIntl(
  ui: ReactElement,
  { locale = "en", ...options }: RenderOptions & { locale?: "en" | "hi" } = {},
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone="Asia/Kolkata">
      <PatientAuthErrorText>{ui}</PatientAuthErrorText>
    </NextIntlClientProvider>,
    options,
  );
}
