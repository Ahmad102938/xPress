"use client";

import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { revokeInvitation } from "../actions";
import { ConfirmDialog } from "./confirm-dialog";
import { useStaffAction } from "./use-staff-action";

type Invitation = { id: string; email: string; roles: string; expires: string };

function RevokeInvitation({ invitation }: { invitation: Invitation }) {
  const t = useTranslations("invite");
  const { run, pending, error } = useStaffAction();
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" className="min-h-11">
          {t("revoke")}
        </Button>
      }
      title={t("revokeTitle")}
      body={t("revokeBody", { email: invitation.email })}
      confirmLabel={t("revokeConfirm")}
      pending={pending}
      error={error}
      onConfirm={(_reason, close) => run(() => revokeInvitation({ id: invitation.id }), close)}
    />
  );
}

export function InvitationList({
  invitations,
  canManage,
}: {
  invitations: Invitation[];
  canManage: boolean;
}) {
  const t = useTranslations("invite");
  if (invitations.length === 0)
    return (
      <p className="mt-3 rounded-xl bg-tint-blue-soft p-4 text-center text-sm text-body">
        {t("openEmpty")}
      </p>
    );
  return (
    <ul className="mt-2 divide-y divide-line">
      {invitations.map((invitation) => (
        <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div>
            <p className="font-semibold break-all">{invitation.email}</p>
            <p className="text-sm text-body">{invitation.roles}</p>
            <p className="text-sm text-body">{t("expires", { date: invitation.expires })}</p>
          </div>
          {canManage && <RevokeInvitation invitation={invitation} />}
        </li>
      ))}
    </ul>
  );
}
