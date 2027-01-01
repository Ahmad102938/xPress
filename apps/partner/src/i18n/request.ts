import { uiMessages } from "@acurexpress/ui";
import { videoMessages } from "@acurexpress/video/messages";
import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { routing } from "./routing";

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  return {
    locale,
    timeZone: "Asia/Kolkata",
    // Shared component strings first (badges, rating, authUi); app namespaces never reuse their names.
    messages: {
      ...uiMessages[locale],
      ...videoMessages[locale],
      ...(await import(`./messages/${locale}.json`)).default,
    },
  };
});
