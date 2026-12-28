"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { deactivateStaff, grantRole, reactivateStaff, revokeRole } from "../actions";
import { ConfirmDialog } from "./confirm-dialog";
import { useStaffAction } from "./use-staff-action";

type Role = { key: string; label: string; is_powerful: boolean };

/** Why an action is blocked, shown next to the disabled button (never colour alone). */
export type Blocked = "self" | "lastSuperAdmin" | "superOnly" | null;

export function RevokeRoleButton({
  userId,
  name,
  role,
  reasonMinChars,
  blocked,
}: {
  userId: string;
  name: string;
  role: Role;
  reasonMinChars: number;
  blocked: Blocked;
}) {
  const t = useTranslations("staffDetail");
  const { run, pending, error } = useStaffAction(reasonMinChars);
  if (blocked === "self") return null;
  if (blocked) {
    return (
      <span className="flex flex-col items-end gap-1">
        <Button type="button" variant="outline" className="min-h-11" disabled>
          {t("revoke")}
        </Button>
        <span className="text-xs text-muted">{t(blocked)}</span>
      </span>
    );
  }
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" className="min-h-11">
          {t("revoke")}
        </Button>
      }
      title={t("revokeTitle", { role: role.label })}
      body={t("revokeBody", { name })}
      confirmLabel={t("revoke")}
      reasonMinChars={reasonMinChars}
      pending={pending}
      error={error}
      onConfirm={(reason, close) =>
        run(() => revokeRole({ userId, roleKey: role.key, reason }), close)
      }
    />
  );
}

export function GrantRole({
  userId,
  name,
  roles,
  canGrantPowerful,
}: {
  userId: string;
  name: string;
  roles: Role[];
  canGrantPowerful: boolean;
}) {
  const t = useTranslations("staffDetail");
  const id = useId();
  const [roleKey, setRoleKey] = useState("");
  const { run, pending, error } = useStaffAction();
  const role = roles.find((r) => r.key === roleKey);
  return (
    <div className="mt-3 flex flex-wrap items-end gap-3 md:mt-4">
      <label htmlFor={`${id}-role`} className="flex flex-col text-sm font-semibold">
        {t("grantLabel")}
        <select
          id={`${id}-role`}
          value={roleKey}
          onChange={(e) => setRoleKey(e.target.value)}
          className="mt-1.5 min-h-11 rounded-lg border border-input px-3 font-normal"
        >
          <option value="">{t("grantPlaceholder")}</option>
          {roles.map((r) => (
            <option key={r.key} value={r.key} disabled={r.is_powerful && !canGrantPowerful}>
              {r.label}
              {r.is_powerful && !canGrantPowerful ? ` (${t("superOnly")})` : ""}
            </option>
          ))}
        </select>
      </label>
      <ConfirmDialog
        trigger={
          <Button type="button" className="min-h-11" disabled={!role}>
            {t("grant")}
          </Button>
        }
        title={t("grantTitle")}
        body={t("grantBody", { name, role: role?.label ?? "" })}
        confirmLabel={t("grant")}
        pending={pending}
        error={error}
        onConfirm={(_reason, close) =>
          run(
            () => grantRole({ userId, roleKey }),
            () => {
              close();
              setRoleKey("");
            },
          )
        }
      />
    </div>
  );
}

export function StatusAction({
  userId,
  name,
  status,
  reasonMinChars,
  blocked,
}: {
  userId: string;
  name: string;
  status: "active" | "deactivated";
  reasonMinChars: number;
  blocked: Blocked;
}) {
  const t = useTranslations("staffDetail");
  const { run, pending, error } = useStaffAction(reasonMinChars);
  if (blocked === "self") return null;
  const deactivate = status === "active";
  const label = deactivate ? t("deactivate") : t("reactivate");
  if (blocked) {
    return (
      <span className="flex flex-col gap-1">
        <Button type="button" variant="outline" className="min-h-11 w-fit" disabled>
          {label}
        </Button>
        <span className="text-xs text-muted">{t(blocked)}</span>
      </span>
    );
  }
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" className="min-h-11">
          {label}
        </Button>
      }
      title={deactivate ? t("deactivateTitle", { name }) : t("reactivateTitle", { name })}
      body={deactivate ? t("deactivateBody") : t("reactivateBody")}
      confirmLabel={label}
      reasonMinChars={reasonMinChars}
      pending={pending}
      error={error}
      onConfirm={(reason, close) =>
        run(
          () =>
            deactivate ? deactivateStaff({ userId, reason }) : reactivateStaff({ userId, reason }),
          close,
        )
      }
    />
  );
}
