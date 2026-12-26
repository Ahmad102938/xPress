"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { setTodayClosure } from "./actions";

/**
 * "Temporarily closed today" for a real shop (docs/specs/shop-partner-p1.md §14.3): `confirm` sets or
 * ends today's closure after the confirm dialog, toasts the result and refreshes the page. Shared by
 * the Today card and the status strip so both behave the same.
 */
export function useTodayClosure(
  initiallyClosed: boolean,
  real: { shopId: string; today: string } | undefined,
) {
  const t = useTranslations("portal.shop.dashboard");
  const tErr = useTranslations("portal.shop.errors");
  const router = useRouter();
  const { toast } = useFeedback();
  const [closed, setClosed] = useState(initiallyClosed);
  const confirm = async (): Promise<boolean> => {
    if (!real) return true;
    const next = !closed;
    const result = await setTodayClosure({ shopId: real.shopId, on: next, date: real.today });
    if (!result.ok) {
      const key = tErr.has(result.error as never) ? result.error : "unavailable";
      toast({ variant: "error", title: tErr("title"), description: tErr(key as never) });
      return false;
    }
    setClosed(next);
    toast({ variant: "success", title: next ? t("closedToday") : t("reopened") });
    router.refresh();
    return true;
  };
  return { closed, setClosed, confirm };
}
