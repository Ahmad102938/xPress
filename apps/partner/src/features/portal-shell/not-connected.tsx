"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";

/**
 * notConnected(): the one handler behind every save, status-change and destructive control in
 * Seed 1 (docs/specs/partner-portal-seed1.md §10). It makes no network call and imports no server
 * action; it shows the app's shared info toast (FeedbackProvider in the root layout).
 */
export function NotConnectedProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

export function useNotConnected(): () => void {
  const t = useTranslations("portal");
  const { toast } = useFeedback();
  return useCallback(() => toast({ variant: "info", title: t("notConnected") }), [toast, t]);
}
