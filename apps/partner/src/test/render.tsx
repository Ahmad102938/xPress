import { uiMessages } from "@acurexpress/ui";
import { videoMessages } from "@acurexpress/video/messages";
import { render, type RenderOptions } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import en from "@/i18n/messages/en.json";
import hi from "@/i18n/messages/hi.json";

const english = { ...uiMessages.en, ...videoMessages.en, ...en };
const messages = {
  en: english,
  // Same keys as English (a unit test checks it); only the `_meta` note differs.
  hi: { ...uiMessages.hi, ...videoMessages.hi, ...hi } as unknown as typeof english,
};

/** Renders with the app + shared messages, as components see them at runtime (English by default). */
export function renderWithIntl(
  ui: ReactElement,
  { locale = "en", ...options }: RenderOptions & { locale?: "en" | "hi" } = {},
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone="Asia/Kolkata">
      {ui}
    </NextIntlClientProvider>,
    options,
  );
}
