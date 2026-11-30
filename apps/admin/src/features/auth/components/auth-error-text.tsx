"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { AuthErrorTextProvider } from "@acurexpress/ui/auth";
import type messages from "@/i18n/messages/en.json";

type ErrorMessageKey = keyof (typeof messages)["auth"]["errors"];

/** The admin site's wording for sign-in errors. Unknown keys fall back to "unavailable". */
export function AdminAuthErrorText({ children }: { children: ReactNode }) {
  const t = useTranslations("auth.errors");
  return (
    <AuthErrorTextProvider
      text={(key) => (t.has(key as ErrorMessageKey) ? t(key as ErrorMessageKey) : t("unavailable"))}
    >
      {children}
    </AuthErrorTextProvider>
  );
}
