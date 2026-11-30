"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { AuthErrorTextProvider } from "@acurexpress/ui/auth";
import type messages from "@/i18n/messages/en.json";

type ErrorMessageKey = keyof (typeof messages)["auth"]["errors"];

/**
 * The patient site's sign-in error wording (auth.errors) for the shared sign-in components
 * (@acurexpress/ui/auth, docs/specs/partner-t5-screens.md §6). Unknown keys fall back to
 * "unavailable", as before the move.
 */
export function PatientAuthErrorText({ children }: { children: ReactNode }) {
  const t = useTranslations("auth.errors");
  return (
    <AuthErrorTextProvider
      text={(key) => (t.has(key as ErrorMessageKey) ? t(key as ErrorMessageKey) : t("unavailable"))}
    >
      {children}
    </AuthErrorTextProvider>
  );
}
