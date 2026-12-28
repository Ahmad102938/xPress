"use client";

import { useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { MailOpen } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import type { TeamInvitation } from "@/features/gate/team";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { workspaceHref } from "@/portal/nav";
import { respondClinicInvite } from "./actions";

/** C2a §6.7: open clinic invitations on the chooser, with Accept and Decline. */
export function Invitations({ invitations }: { invitations: TeamInvitation[] }) {
  const t = useTranslations("portal.invitations");
  const tRole = useTranslations("portal.teamRoles");
  const tErr = useTranslations("portal.shop.errors");
  const router = useRouter();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);

  const respond = async (id: string, accept: boolean): Promise<boolean> => {
    setBusy(id);
    const result = await respondClinicInvite({ invitationId: id, accept }).catch(
      () => ({ ok: false, error: "unavailable" }) as const,
    );
    setBusy(null);
    if (!result.ok) {
      const key = tErr.has(result.error as never) ? result.error : "unavailable";
      toast({ variant: "error", title: tErr("title"), description: tErr(key as never) });
      router.refresh();
      return false;
    }
    toast({ variant: "success", title: accept ? t("accepted") : t("declined") });
    if (accept && result.workspaceId) router.push(workspaceHref(result.workspaceId, "clinic"));
    else router.refresh();
    return true;
  };

  return (
    <section aria-labelledby="invitations-title" className="mt-5 md:mt-8">
      <h2
        id="invitations-title"
        className="flex items-center gap-2 text-sm font-bold tracking-wide text-body uppercase"
      >
        <MailOpen aria-hidden="true" className="size-4" />
        {t("title")}
      </h2>
      <p className="mt-1 text-sm text-body">{t("intro")}</p>
      <ul className="mt-3 grid gap-3">
        {invitations.map((inv) => (
          <li key={inv.id} className="panel flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="font-semibold [overflow-wrap:anywhere] text-ink">
                {t("from", { name: inv.name ?? inv.reference, reference: inv.reference })}
              </p>
              <p className="text-sm text-body">{tRole(inv.role)}</p>
            </div>
            <button
              type="button"
              className={buttonClass.primary}
              disabled={busy === inv.id}
              onClick={() => void respond(inv.id, true)}
            >
              {t("accept")}
            </button>
            <ConfirmDialog
              trigger={
                <button type="button" className={buttonClass.outline} disabled={busy === inv.id}>
                  {t("decline")}
                </button>
              }
              title={t("declineTitle")}
              description={t("declineBody")}
              confirmLabel={t("decline")}
              onConfirm={() => respond(inv.id, false)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
