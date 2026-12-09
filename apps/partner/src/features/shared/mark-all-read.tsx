"use client";
import { useRouter } from "@/i18n/navigation";

import { useState } from "react";
import { CheckCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import { markNotificationsRead } from "@/features/notifications/actions";
import { useNotConnected } from "@/features/portal-shell/not-connected";
import { buttonClass } from "@/features/portal-shell/ui/card";

/** "Mark all as read". Seed 1 pages: notConnected(). P1 real shops (`shopId`): saves (§14.3). */
export function MarkAllRead({ label, shopId }: { label: string; shopId?: string }) {
  const notConnected = useNotConnected();
  const router = useRouter();
  const t = useTranslations("portal");
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const onClick = () => {
    if (!shopId) return notConnected();
    setBusy(true);
    void markNotificationsRead({ shopId, ids: null })
      .then((result) => {
        if (result.ok) {
          toast({ variant: "success", title: t("notificationsPage.marked") });
          router.refresh();
        } else {
          toast({
            variant: "error",
            title: t("shop.errors.title"),
            description: t("shop.errors.unavailable"),
          });
        }
      })
      .finally(() => setBusy(false));
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-busy={busy || undefined}
      className={buttonClass.secondary}
    >
      <CheckCheck aria-hidden="true" className="size-4" />
      {label}
    </button>
  );
}
