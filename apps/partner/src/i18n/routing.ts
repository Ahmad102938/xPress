import { defineRouting } from "next-intl/routing";

/** English unprefixed, Hindi at /hi/... (same as the patient site; docs/specs/partner-t5-screens.md §4). */
export const routing = defineRouting({
  locales: ["en", "hi"],
  defaultLocale: "en",
  localePrefix: "as-needed",
});

export type Locale = (typeof routing.locales)[number];
