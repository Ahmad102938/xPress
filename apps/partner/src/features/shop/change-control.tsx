"use client";
import { useRouter } from "@/i18n/navigation";

import { useState } from "react";
import { Hourglass, Info } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import type { ShopChangeKind, ShopProfileReal } from "@/portal/data";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { withdrawShopChange } from "./actions";
import { ChangeRequestPanel } from "./change-request-panel";

/** A request's proposed values as one line (dates and phones as stored). */
function summary(proposed: Record<string, unknown>): string {
  return Object.values(proposed)
    .filter((v) => typeof v === "string" && v.trim() !== "")
    .join(", ");
}

/**
 * The state of one reviewed item (docs/specs/shop-partner-p1.md §14.3): a pending request shows "Waiting
 * for HCQ review" with Withdraw; otherwise "Request change" opens the panel. The last rejection shows the
 * staff reason. Only the database decides whether a request is allowed.
 */
export function ChangeControl({
  kind,
  label,
  shopId,
  current,
  maskedEmail,
}: {
  kind: ShopChangeKind;
  label?: string;
  shopId: string;
  current: { name: string; primaryPhone: string; real: ShopProfileReal };
  maskedEmail: string | null;
}) {
  const t = useTranslations("portal.shop.changes");
  const tErr = useTranslations("portal.shop.errors");
  const router = useRouter();
  const { toast } = useFeedback();
  const [open, setOpen] = useState(false);
  const state = current.real.changes.find((c) => c.kind === kind);
  const pending = state?.open ?? null;
  const rejected = !pending && state?.lastDecided?.status === "rejected" ? state.lastDecided : null;
  const field = t(`kinds.${kind}`);

  const withdraw = async (): Promise<boolean> => {
    if (!pending) return true;
    const result = await withdrawShopChange({ requestId: pending.id });
    if (!result.ok) {
      const key = tErr.has(result.error as never) ? result.error : "unavailable";
      toast({ variant: "error", title: tErr("title"), description: tErr(key as never) });
      return false;
    }
    toast({ variant: "success", title: t("withdrawn") });
    router.refresh();
    return true;
  };

  return (
    <div className="grid gap-2">
      {pending ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-tint-blue-soft p-3 ring-1 ring-line">
          <p className="flex min-w-0 flex-1 items-start gap-2 text-sm text-ink">
            <Hourglass aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-deep-blue" />
            <span className="min-w-0">
              <span className="block font-semibold">
                {pending.escalated ? t("escalated") : t("waiting")}
              </span>
              {summary(pending.proposed) && (
                <span className="block break-words text-body">
                  {t("proposed", { value: summary(pending.proposed) })}
                </span>
              )}
            </span>
          </p>
          <ConfirmDialog
            trigger={
              <button
                type="button"
                className={buttonClass.outline}
                aria-label={`${t("withdraw")}: ${field}`}
              >
                {t("withdraw")}
              </button>
            }
            title={t("withdrawTitle")}
            description={t("withdrawBody")}
            confirmLabel={t("withdraw")}
            onConfirm={withdraw}
          />
        </div>
      ) : (
        <div>
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={`${label ?? t("requestChange")}: ${field}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-brand-blue hover:bg-tint-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none pointer-fine:min-h-10"
          >
            {label ?? t("requestChange")}
          </button>
        </div>
      )}
      {rejected?.reason && (
        <p className="flex items-start gap-2 text-sm break-words text-ink">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-body" />
          {t("rejected", { reason: rejected.reason })}
        </p>
      )}
      {!pending && (
        <ChangeRequestPanel
          open={open}
          onOpenChange={setOpen}
          shopId={shopId}
          kind={kind}
          current={current}
          maskedEmail={maskedEmail}
        />
      )}
    </div>
  );
}
