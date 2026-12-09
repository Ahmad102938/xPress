"use client";
import { useRouter } from "@/i18n/navigation";

import { useId, useState } from "react";
import { Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import type { ProfileStateKey } from "@/portal/data";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { submitShopProfile } from "./actions";

/**
 * "Submit profile for review" in the checklist footer (docs/specs/shop-partner-p1.md §14.3, P-10).
 * Disabled with its reason until the database says it can be submitted (can_submit); the database checks
 * again and names any missing steps.
 */
export function SubmitProfileButton({
  shopId,
  state,
  canSubmit,
}: {
  shopId: string;
  state: ProfileStateKey;
  canSubmit: boolean;
}) {
  const t = useTranslations("portal");
  const router = useRouter();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const id = useId();
  const open = state === "draft" || state === "changes_requested";
  const why = !open
    ? state === "in_review"
      ? t("profileState.submitInReview")
      : t("profileState.submitNotNow")
    : canSubmit
      ? null
      : t("profileState.submitDisabled");
  const submit = () => {
    setBusy(true);
    void submitShopProfile({ shopId })
      .then((result) => {
        if (result.ok) {
          toast({ variant: "success", title: t("profileState.submitted") });
          router.refresh();
          return;
        }
        const steps = result.steps?.length
          ? t("profileState.missing", {
              steps: result.steps
                .map((s) =>
                  t(
                    `checklist.${s === "shop_profile" ? "shopProfile" : s === "address" ? "verifiedAddress" : s}.label` as never,
                  ),
                )
                .join(", "),
            })
          : undefined;
        const key = t.has(`shop.errors.${result.error}` as never) ? result.error : "unavailable";
        toast({
          variant: "error",
          title: t("shop.errors.title"),
          description: steps ?? t(`shop.errors.${key}` as never),
        });
      })
      .finally(() => setBusy(false));
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={submit}
        disabled={busy || why !== null}
        aria-busy={busy || undefined}
        aria-describedby={why ? `${id}-why` : undefined}
        className={buttonClass.primary}
      >
        <Send aria-hidden="true" className="size-4" />
        {t("profileState.submit")}
      </button>
      {why && (
        <p id={`${id}-why`} className="text-sm text-body">
          {why}
        </p>
      )}
    </div>
  );
}
