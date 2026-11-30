"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { emailSchema } from "@acurexpress/core";
import { Button } from "@acurexpress/ui";
import { inviteStaff } from "../actions";
import { useStaffAction } from "./use-staff-action";

type Role = {
  key: string;
  label: string;
  description: string;
  is_powerful: boolean;
  permissions: string[];
};

/** Invite: email + roles, a confirm step, then the sign-in URL to pass on (no email is sent). */
export function InviteForm({
  roles,
  canGrantPowerful,
  signInUrl,
}: {
  roles: Role[];
  canGrantPowerful: boolean;
  signInUrl: string;
}) {
  const t = useTranslations("invite");
  const tErr = useTranslations("errors");
  const id = useId();
  const [email, setEmail] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [step, setStep] = useState<"edit" | "confirm" | "done">("edit");
  const [localError, setLocalError] = useState<string | null>(null);
  const { run, pending, error } = useStaffAction();

  const labels = roles
    .filter((r) => selected.includes(r.key))
    .map((r) => r.label)
    .join(", ");

  if (step === "done") {
    return (
      <div
        role="status"
        className="rounded-xl border border-green-accent/40 bg-tint-green p-4 text-ink"
      >
        <p>{t("success", { url: signInUrl })}</p>
        <Button
          type="button"
          variant="outline"
          className="mt-3 min-h-11"
          onClick={() => {
            setEmail("");
            setSelected([]);
            setStep("edit");
          }}
        >
          {t("another")}
        </Button>
      </div>
    );
  }

  if (step === "confirm") {
    return (
      <div>
        <h2 className="text-lg font-bold">{t("confirmTitle")}</h2>
        <p className="mt-2">{t("confirmBody", { email, roles: labels })}</p>
        {error && (
          <p role="alert" className="mt-3 rounded-md border border-error p-3 text-sm text-error">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-3">
          <Button
            type="button"
            className="min-h-11"
            disabled={pending}
            aria-busy={pending}
            onClick={() =>
              run(
                () => inviteStaff({ email, roleKeys: selected }),
                () => setStep("done"),
              )
            }
          >
            {pending ? t("pending") : t("confirm")}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => setStep("edit")}
          >
            {t("edit")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const parsed = emailSchema.safeParse(email);
        if (!parsed.success) return setLocalError(tErr("invalid_input"));
        if (selected.length === 0) return setLocalError(t("rolesHint"));
        setEmail(parsed.data);
        setLocalError(null);
        setStep("confirm");
      }}
    >
      <label htmlFor={`${id}-email`} className="block text-sm font-semibold">
        {t("emailLabel")}
      </label>
      <input
        id={`${id}-email`}
        type="email"
        autoComplete="off"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="mt-1.5 min-h-11 w-full rounded-lg border border-input px-3 focus-visible:border-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue/30 focus-visible:outline-none"
      />
      <fieldset className="mt-4">
        <legend className="text-sm font-semibold">{t("rolesLabel")}</legend>
        <p className="text-sm text-body">{t("rolesHint")}</p>
        <ul className="mt-3 grid gap-2">
          {roles.map((role) => {
            const blocked = role.is_powerful && !canGrantPowerful;
            return (
              <li
                key={role.key}
                className="rounded-xl border border-line p-3 has-[:checked]:border-brand-blue has-[:checked]:bg-tint-blue-soft has-[:disabled]:bg-page"
              >
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-5 accent-brand-blue"
                    disabled={blocked}
                    checked={selected.includes(role.key)}
                    onChange={(e) =>
                      setSelected((s) =>
                        e.target.checked ? [...s, role.key] : s.filter((k) => k !== role.key),
                      )
                    }
                    aria-describedby={`${id}-${role.key}-desc`}
                  />
                  <span>
                    <span className="font-semibold">{role.label}</span>
                    <span id={`${id}-${role.key}-desc`} className="block text-sm text-body">
                      {role.description}{" "}
                      <span className="mt-1 block font-mono text-xs text-body">
                        {role.permissions.join(", ")}
                      </span>
                      {blocked && <span className="block font-semibold">{t("superOnly")}</span>}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      {localError && (
        <p role="alert" className="mt-3 rounded-md border border-error p-3 text-sm text-error">
          {localError}
        </p>
      )}
      <Button type="submit" className="mt-5 min-h-11 w-full sm:w-auto">
        {t("review")}
      </Button>
    </form>
  );
}
