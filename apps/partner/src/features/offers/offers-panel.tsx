"use client";

import { CircleCheck, CircleMinus, TicketPercent } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { setClinicOffers } from "@/features/clinic-team/actions";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";

/** OF1 (docs/specs/offers-of1-discounts.md §3): "Accept HCQ offers", off until the owner turns it on. */
export function OffersPanel({
  workspaceId,
  on,
  owner,
}: {
  workspaceId: string;
  on: boolean;
  /** Only the owner decides; the team sees the state. */
  owner: boolean;
}) {
  const t = useTranslations("portal.clinicOffers");
  const tErr = useTranslations("portal.shop.errors");
  const router = useRouter();
  const { toast } = useFeedback();
  const change = async () => {
    const r = await setClinicOffers({ workspaceId, on: !on }).catch(
      () => ({ ok: false, error: "unavailable" }) as const,
    );
    if (!r.ok) {
      const key = tErr.has(r.error as never) ? r.error : "unavailable";
      toast({ variant: "error", title: tErr("title"), description: tErr(key as never) });
      return false;
    }
    toast({ variant: "success", title: t(on ? "stopped" : "started") });
    router.refresh();
    return true;
  };
  const key = on ? "stop" : "start";
  return (
    <section
      aria-labelledby="clinic-offers"
      className="panel grid gap-2 bg-panel p-4 md:p-5 xl:p-6"
    >
      <h2 id="clinic-offers" className="flex items-center gap-2 text-lg font-semibold text-ink">
        <TicketPercent aria-hidden="true" className="size-5 text-brand-blue" />
        {t("title")}
      </h2>
      <p className="flex items-center gap-2 text-sm font-semibold text-ink">
        {on ? (
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-brand-green" />
        ) : (
          <CircleMinus aria-hidden="true" className="size-4 shrink-0 text-body" />
        )}
        {t(on ? "on" : "off")}
      </p>
      <ul className="grid max-w-prose list-disc gap-1 pl-5 text-sm text-body">
        {(["collect", "repaid", "mark", "fee"] as const).map((k) => (
          <li key={k}>{t(`terms.${k}`)}</li>
        ))}
      </ul>
      {owner ? (
        <div>
          <ConfirmDialog
            trigger={
              <button type="button" className={on ? buttonClass.outline : buttonClass.primary}>
                {t(`${key}.label`)}
              </button>
            }
            title={t(`${key}.title`)}
            description={t(`${key}.body`)}
            confirmLabel={t(`${key}.label`)}
            destructive={false}
            onConfirm={change}
          />
        </div>
      ) : (
        <p className="text-sm text-body">{t("ownerOnly")}</p>
      )}
    </section>
  );
}
