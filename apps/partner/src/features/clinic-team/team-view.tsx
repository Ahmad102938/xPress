"use client";

import { useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { MailPlus, UsersRound } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { StatusBadge } from "@/features/portal-shell/ui/status-badge";
import type { ShopActionResult } from "@/features/shop/result";
import { cancelClinicInvite, inviteClinicMember, leaveClinic, removeClinicMember } from "./actions";
import type { ClinicTeamVM, TeamRow } from "./data";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** C2a §6.7: the clinic team. The owner invites, cancels and removes; a clinic admin can leave. */
export function TeamView({ workspaceId, vm }: { workspaceId: string; vm: ClinicTeamVM }) {
  const t = useTranslations("portal.team");
  const tRole = useTranslations("portal.teamRoles");
  const tErr = useTranslations("portal.shop.errors");
  const format = useFormatter();
  const router = useRouter();
  const { toast } = useFeedback();
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"clinic_admin" | "clinic_staff">("clinic_admin");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fail = (result: Extract<ShopActionResult, { ok: false }>) => {
    const key = tErr.has(result.error as never) ? result.error : "unavailable";
    toast({ variant: "error", title: tErr("title"), description: tErr(key as never) });
  };
  const run = async (
    action: () => Promise<ShopActionResult>,
    success: string,
    after?: () => void,
  ): Promise<boolean> => {
    const result = await action().catch(() => ({ ok: false, error: "unavailable" }) as const);
    if (!result.ok) {
      fail(result);
      return false;
    }
    toast({ variant: "success", title: success });
    after?.();
    router.refresh();
    return true;
  };

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    if (!EMAIL.test(value)) {
      setError(t("emailInvalid"));
      return;
    }
    setError(null);
    setBusy(true);
    await run(
      () => inviteClinicMember({ workspaceId, email: value, role: inviteRole }),
      t("invited"),
      () => setEmail(""),
    );
    setBusy(false);
  };

  const me = vm.rows.find((r) => r.isMe);
  return (
    <div className="mt-3.5 grid gap-3.5 md:mt-5 md:gap-5 lg:grid-cols-12">
      <div className="grid content-start gap-3.5 md:gap-5 lg:col-span-8">
        <Card title={t("listTitle")} icon={UsersRound}>
          <ul className="divide-y divide-line md:px-5 md:pb-2">
            {vm.rows.map((row) => (
              <MemberRow
                key={row.id}
                row={row}
                canManage={vm.canManage}
                roleLabel={tRole(row.role)}
                since={
                  row.invitedAt
                    ? format.dateTime(new Date(row.invitedAt), { dateStyle: "medium" })
                    : null
                }
                onCancel={() =>
                  run(() => cancelClinicInvite({ workspaceId, memberId: row.id }), t("cancelled"))
                }
                onRemove={() =>
                  run(() => removeClinicMember({ workspaceId, memberId: row.id }), t("removed"))
                }
              />
            ))}
          </ul>
        </Card>
        {me && me.role !== "owner" && (
          <div>
            <ConfirmDialog
              trigger={
                <button type="button" className={buttonClass.danger}>
                  {t("leave")}
                </button>
              }
              title={t("leaveTitle")}
              description={t("leaveBody")}
              confirmLabel={t("leave")}
              onConfirm={() =>
                run(
                  () => leaveClinic({ workspaceId }),
                  t("left"),
                  () => router.push("/dashboard"),
                )
              }
            />
          </div>
        )}
      </div>
      <div className="lg:col-span-4">
        {vm.canManage ? (
          <Card title={t("inviteTitle")} icon={MailPlus} description={t("inviteHint")}>
            <form noValidate onSubmit={invite} className="grid gap-4 md:px-5 md:pb-5">
              <Field label={t("email")} required error={error}>
                {({ id, describedBy, invalid }) => (
                  <input
                    id={id}
                    type="email"
                    inputMode="email"
                    autoComplete="off"
                    className={inputClass}
                    value={email}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    aria-required="true"
                    onChange={(e) => setEmail(e.target.value)}
                  />
                )}
              </Field>
              {/* C7b-1: a clinic admin manages the clinic; Clinic Staff (front desk) see appointments only. */}
              <fieldset className="grid gap-2">
                <legend className="text-sm font-semibold text-ink">{t("roleLegend")}</legend>
                {(["clinic_admin", "clinic_staff"] as const).map((r) => (
                  <label key={r} className="flex min-h-11 items-start gap-2 text-sm">
                    <input
                      type="radio"
                      name="invite-role"
                      className="mt-1"
                      checked={inviteRole === r}
                      onChange={() => setInviteRole(r)}
                    />
                    <span>
                      <span className="font-semibold text-ink">{tRole(r)}</span>
                      <span className="block text-body">{t(`roleHint.${r}`)}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <button type="submit" className={buttonClass.primary} disabled={busy}>
                {t("invite")}
              </button>
            </form>
          </Card>
        ) : (
          <p className="panel p-4 text-sm text-body sm:p-5">{t("ownerOnly")}</p>
        )}
      </div>
    </div>
  );
}

function MemberRow({
  row,
  canManage,
  roleLabel,
  since,
  onCancel,
  onRemove,
}: {
  row: TeamRow;
  canManage: boolean;
  roleLabel: string;
  since: string | null;
  onCancel: () => Promise<boolean>;
  onRemove: () => Promise<boolean>;
}) {
  const t = useTranslations("portal.team");
  const who = row.name ?? row.email ?? "";
  const tone = row.status === "active" ? "success" : row.status === "invited" ? "info" : "neutral";
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-semibold [overflow-wrap:anywhere] text-ink">
          {who}
          {row.isMe && <span className="ml-2 text-sm font-normal text-body">({t("you")})</span>}
        </p>
        <p className="text-sm [overflow-wrap:anywhere] text-body">
          {roleLabel}
          {row.name && row.email ? ` · ${row.email}` : ""}
          {row.status === "invited" ? ` · ${t("pendingInvite")}` : ""}
          {since && row.status === "invited" ? ` · ${since}` : ""}
        </p>
      </div>
      <StatusBadge tone={tone} label={t(`status.${row.status}`)} />
      {canManage && row.status === "invited" && (
        <ConfirmDialog
          trigger={
            <button
              type="button"
              className={buttonClass.outline}
              aria-label={`${t("cancel")}: ${who}`}
            >
              {t("cancel")}
            </button>
          }
          title={t("cancelTitle")}
          description={t("cancelBody")}
          confirmLabel={t("cancel")}
          onConfirm={onCancel}
        />
      )}
      {canManage && row.status === "active" && row.role !== "owner" && (
        <ConfirmDialog
          trigger={
            <button
              type="button"
              className={buttonClass.outline}
              aria-label={`${t("remove")}: ${who}`}
            >
              {t("remove")}
            </button>
          }
          title={t("removeTitle")}
          description={t("removeBody")}
          confirmLabel={t("remove")}
          onConfirm={onRemove}
        />
      )}
    </li>
  );
}
