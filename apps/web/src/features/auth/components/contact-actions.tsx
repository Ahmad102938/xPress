"use client";

import { useEffect, useId, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { emailSchema, maskEmail, maskPhone, normalizeIndianPhone } from "@acurexpress/core";
import { Button } from "@acurexpress/ui";
import { CheckCircle2 } from "lucide-react";
import { Link } from "@/i18n/navigation";
import {
  addEmail,
  addPhone,
  connectGoogle,
  setMarketing,
  verifyAddEmail,
  verifyAddPhone,
  type ProfileResult,
} from "../actions";
import { useReverify } from "./reverify-dialog";
import { ErrorNotice, inputClass, type ErrorKey } from "@acurexpress/ui/auth";

/**
 * Sign-in methods (docs/specs/auth.md Part C, CUJ 6-8; signed-in-home item 43): add or change a
 * phone or email, connect Google, and the marketing choice. "Already in use" appears before any
 * code (accepted). Contacts are shown masked. Each change needs a recent sign-in: when the server
 * answers `reauth_required`, the re-verify dialog opens and the step is retried.
 * Changing an existing email takes two codes, one from each address (docs/specs/
 * auth-email-change-two-codes.md); the server decides when the change is done.
 */

type Which = "new" | "current";
type Editing =
  | { kind: "none" }
  | { kind: "phone"; stage: "enter" | "code"; value: string }
  | {
      kind: "email";
      stage: "enter" | "code";
      value: string;
      /** "change" when the account already has an email: two codes, one per address. */
      mode: "add" | "change";
      confirmed: Record<Which, boolean>;
    };

export interface ContactActionsProps {
  phone: string | null;
  email: string | null;
  googleConnected: boolean;
  googleEnabled: boolean;
  marketing: boolean;
  /** `?link=` result from the Google callback. */
  initialResult: string | null;
  /**
   * The support page, shown under an email change ("no access to your current email?") only when
   * real support contacts exist (not TODO_HCQ placeholders).
   */
  supportHref?: string | null;
}

const RESULT_SUCCESS = new Set(["added_phone", "added_email", "changed_email", "google"]);

export function ContactActions(props: ContactActionsProps) {
  const t = useTranslations("account");
  const router = useRouter();
  const id = useId();
  const [editing, setEditing] = useState<Editing>({ kind: "none" });
  const [error, setError] = useState<ErrorKey | null>(
    props.initialResult && !RESULT_SUCCESS.has(props.initialResult) ? props.initialResult : null,
  );
  const [result, setResult] = useState<string | null>(
    props.initialResult && RESULT_SUCCESS.has(props.initialResult) ? props.initialResult : null,
  );
  const [marketing, setMarketingState] = useState(props.marketing);
  const [marketingSaved, setMarketingSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const { guard, dialog } = useReverify();
  /** Email change: one error slot per code field, and the "one confirmed" status. */
  const [fieldError, setFieldError] = useState<Partial<Record<Which, ErrorKey>>>({});
  const [progress, setProgress] = useState(false);
  const [changedTo, setChangedTo] = useState<string | null>(null);
  /** Where focus goes after a step; `n` re-runs the effect for the same target twice in a row. */
  const [focusTarget, setFocus] = useState<{ to: "value" | Which | "result"; n: number } | null>(
    null,
  );
  const setFocusTarget = (to: "value" | Which | "result") =>
    setFocus((prev) => ({ to, n: (prev?.n ?? 0) + 1 }));
  useEffect(() => {
    if (!focusTarget) return;
    const target =
      focusTarget.to === "value"
        ? `${id}-value`
        : focusTarget.to === "result"
          ? `${id}-result`
          : // The add-email and phone forms have one code field.
            document.getElementById(`${id}-code-${focusTarget.to}`)
            ? `${id}-code-${focusTarget.to}`
            : `${id}-code`;
    document.getElementById(target)?.focus();
  }, [focusTarget, id]);

  function begin(kind: "phone" | "email") {
    setError(null);
    setResult(null);
    setFieldError({});
    setProgress(false);
    setEditing(
      kind === "phone"
        ? { kind, stage: "enter", value: "" }
        : {
            kind,
            stage: "enter",
            value: "",
            mode: props.email ? "change" : "add",
            confirmed: { new: false, current: false },
          },
    );
  }

  /** Back to the email step: the codes sent can no longer finish the change. */
  function restartChange(message: ErrorKey) {
    setFieldError({});
    setProgress(false);
    setEditing({
      kind: "email",
      stage: "enter",
      value: "",
      mode: "change",
      confirmed: { new: false, current: false },
    });
    setError(message);
    setFocusTarget("value");
  }

  function changeDone(newEmail: string) {
    setChangedTo(maskEmail(newEmail));
    setResult("changed_email");
    setEditing({ kind: "none" });
    setFieldError({});
    setProgress(false);
    setFocusTarget("result");
    router.refresh();
  }

  /** Email change: checks each open field in turn (new first), one code per call. */
  function verifyChange(form: FormData) {
    if (editing.kind !== "email") return;
    const state = editing;
    const codes: Record<Which, string> = {
      new: String(form.get("code_new") ?? "").replace(/\D/g, ""),
      current: String(form.get("code_current") ?? "").replace(/\D/g, ""),
    };
    const open = (["new", "current"] as const).filter((w) => !state.confirmed[w]);
    const missing = open.filter((w) => codes[w].length !== 6);
    setError(null);
    setFieldError(Object.fromEntries(missing.map((w) => [w, "enter_six_digits"])));
    const ready = open.filter((w) => codes[w].length === 6);
    if (ready.length === 0) {
      if (missing[0]) setFocusTarget(missing[0]);
      return;
    }
    startTransition(async () => {
      const confirmed = { ...state.confirmed };
      for (const which of ready) {
        let attempt = 0;
        // After a re-verify the current address's code is no longer valid (an email re-verify
        // replaces it), so the change starts again instead of retrying.
        const response = await guard("change_email", () =>
          attempt++ === 0
            ? verifyAddEmail({ email: state.value, code: codes[which], address: which })
            : Promise.resolve<ProfileResult>({ ok: false, error: "restart" }),
        );
        if (!response) return;
        if (!response.ok) {
          if (response.error === "restart") return restartChange("restart");
          setEditing({ ...state, confirmed });
          setFieldError((prev) => ({
            ...prev,
            [which]:
              response.error === "invalid_input" && response.issue
                ? response.issue
                : response.error,
          }));
          setProgress(confirmed.new || confirmed.current);
          setFocusTarget(which);
          return;
        }
        if (response.emailChange === "done") return changeDone(state.value);
        confirmed[which] = true;
      }
      // Both checked and still not done: these codes can't finish it.
      if (confirmed.new && confirmed.current) return restartChange("restart");
      setEditing({ ...state, confirmed });
      setProgress(true);
      const next = (["new", "current"] as const).find((w) => !confirmed[w]);
      if (next) setFocusTarget(next);
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editing.kind === "none") return;
    const form = new FormData(event.currentTarget);
    setError(null);

    if (editing.stage === "enter") {
      const raw = String(form.get("value") ?? "");
      const value =
        editing.kind === "phone"
          ? normalizeIndianPhone(raw)
          : (emailSchema.safeParse(raw).data ?? null);
      if (!value) {
        setError(editing.kind === "phone" ? "invalid_phone" : "invalid_email");
        return;
      }
      const action =
        editing.kind === "phone"
          ? props.phone
            ? "change_phone"
            : "add_phone"
          : props.email
            ? "change_email"
            : "add_email";
      startTransition(async () => {
        const response = await guard(action, () =>
          editing.kind === "phone" ? addPhone({ phone: value }) : addEmail({ email: value }),
        );
        if (!response) return;
        if (!response.ok)
          setError(
            response.error === "invalid_input" && response.issue ? response.issue : response.error,
          );
        else {
          setEditing(
            editing.kind === "phone"
              ? { kind: "phone", stage: "code", value }
              : { ...editing, stage: "code", value, confirmed: { new: false, current: false } },
          );
          setFieldError({});
          setProgress(false);
          setFocusTarget("new");
        }
      });
      return;
    }

    if (editing.kind === "email" && editing.mode === "change") {
      verifyChange(form);
      return;
    }

    const code = String(form.get("code") ?? "").replace(/\D/g, "");
    const verifyAction =
      editing.kind === "phone"
        ? props.phone
          ? "change_phone"
          : "add_phone"
        : props.email
          ? "change_email"
          : "add_email";
    startTransition(async () => {
      const response = await guard(verifyAction, () =>
        editing.kind === "phone"
          ? verifyAddPhone({ phone: editing.value, code })
          : verifyAddEmail({ email: editing.value, code }),
      );
      if (!response) return;
      if (!response.ok) {
        setError(
          response.error === "invalid_input" && response.issue ? response.issue : response.error,
        );
        return;
      }
      setResult(editing.kind === "phone" ? "added_phone" : "added_email");
      setEditing({ kind: "none" });
      router.refresh();
    });
  }

  function google() {
    setError(null);
    startTransition(async () => {
      const response = await guard("connect_google", () => connectGoogle());
      if (!response) return;
      if (response.ok) window.location.assign(response.url);
      else setError(response.error);
    });
  }

  function toggleMarketing(next: boolean) {
    setMarketingState(next);
    setMarketingSaved(false);
    startTransition(async () => {
      const response = await setMarketing({ granted: next });
      if (response.ok) setMarketingSaved(true);
      else {
        setMarketingState(!next);
        setError(response.error);
      }
    });
  }

  const row = "flex flex-wrap items-center justify-between gap-2 border-b border-line py-3";

  return (
    <div>
      {dialog}
      <h2 className="text-base font-bold text-ink md:text-lg">{t("sectionMethods")}</h2>
      <dl className="mt-2">
        <div className={row}>
          <dt className="text-sm font-semibold text-ink">{t("phone")}</dt>
          <dd className="flex items-center gap-2 text-sm text-body">
            {props.phone ? maskPhone(props.phone) : t("notAdded")}
            {editing.kind === "none" ? (
              <Button size="sm" variant="outline" onClick={() => begin("phone")}>
                {props.phone ? t("change") : t("addPhone")}
              </Button>
            ) : null}
          </dd>
        </div>
        <div className={row}>
          <dt className="text-sm font-semibold text-ink">{t("email")}</dt>
          <dd className="flex items-center gap-2 text-sm text-body">
            {props.email ? maskEmail(props.email) : t("notAdded")}
            {editing.kind === "none" ? (
              <Button size="sm" variant="outline" onClick={() => begin("email")}>
                {props.email ? t("change") : t("addEmail")}
              </Button>
            ) : null}
          </dd>
        </div>
        {props.googleEnabled || props.googleConnected ? (
          <div className={row}>
            <dt className="text-sm font-semibold text-ink">{t("google")}</dt>
            <dd className="flex items-center gap-2 text-sm text-body">
              {props.googleConnected ? t("connected") : t("notConnected")}
              {!props.googleConnected && props.googleEnabled ? (
                <Button size="sm" variant="outline" onClick={google} disabled={pending}>
                  {t("connectGoogle")}
                </Button>
              ) : null}
            </dd>
          </div>
        ) : null}
      </dl>

      {editing.kind !== "none" ? (
        <form
          onSubmit={submit}
          noValidate
          className="mt-3 rounded-lg border border-line p-4 md:mt-4"
        >
          {editing.stage === "enter" ? (
            <>
              <label htmlFor={`${id}-value`} className="block text-sm font-semibold text-ink">
                {editing.kind === "phone" ? t("phone") : t("email")}
              </label>
              <input
                id={`${id}-value`}
                name="value"
                type={editing.kind === "phone" ? "tel" : "email"}
                inputMode={editing.kind === "phone" ? "numeric" : "email"}
                autoComplete={editing.kind === "phone" ? "tel-national" : "email"}
                className={`${inputClass} mt-1`}
                aria-describedby={`${id}-error`}
              />
            </>
          ) : editing.kind === "email" && editing.mode === "change" ? (
            <>
              <p className="text-sm text-ink">{t("codesSentBoth")}</p>
              {(["new", "current"] as const).map((which) => {
                const destination = maskEmail(
                  which === "new" ? editing.value : (props.email ?? ""),
                );
                const done = editing.confirmed[which];
                return (
                  <div key={which} className="mt-3">
                    <label
                      htmlFor={`${id}-code-${which}`}
                      className="block text-sm font-semibold text-ink"
                    >
                      {which === "new"
                        ? t("codeForNew", { destination })
                        : t("codeForCurrent", { destination })}
                    </label>
                    <div className="mt-1 flex items-center gap-3">
                      <input
                        id={`${id}-code-${which}`}
                        name={`code_${which}`}
                        type="text"
                        inputMode="numeric"
                        autoComplete={which === "new" ? "one-time-code" : "off"}
                        maxLength={6}
                        readOnly={done}
                        aria-invalid={fieldError[which] ? true : undefined}
                        aria-describedby={`${id}-error-${which}`}
                        className={`${inputClass} text-center font-mono tracking-[0.5em] read-only:bg-page`}
                      />
                      {done ? (
                        <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-green-ink">
                          <CheckCircle2 aria-hidden="true" className="size-4" />
                          {t("confirmed")}
                        </span>
                      ) : null}
                    </div>
                    <ErrorNotice id={`${id}-error-${which}`} error={fieldError[which] ?? null} />
                  </div>
                );
              })}
              {progress ? (
                <p role="status" className="mt-3 text-sm text-ink">
                  {t("oneConfirmed")}
                </p>
              ) : null}
            </>
          ) : (
            <>
              <label htmlFor={`${id}-code`} className="block text-sm font-semibold text-ink">
                {t("codeSent", {
                  destination:
                    editing.kind === "phone" ? maskPhone(editing.value) : maskEmail(editing.value),
                })}
              </label>
              <input
                id={`${id}-code`}
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                className={`${inputClass} mt-1 text-center font-mono tracking-[0.5em]`}
                aria-describedby={`${id}-error`}
              />
            </>
          )}
          <ErrorNotice id={`${id}-error`} error={error} />
          <div className="mt-3 flex gap-2">
            <Button type="submit" disabled={pending} aria-busy={pending}>
              {editing.kind === "email" && editing.mode === "change"
                ? editing.stage === "enter"
                  ? t("sendCodes")
                  : t("verifyCodes")
                : editing.stage === "enter"
                  ? t("sendCode")
                  : t("verify")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setEditing({ kind: "none" });
                setError(null);
                setFieldError({});
                setProgress(false);
              }}
            >
              {t("cancel")}
            </Button>
          </div>
          {editing.kind === "email" &&
          editing.mode === "change" &&
          editing.stage === "code" &&
          props.supportHref ? (
            <p className="mt-3 text-sm text-body">
              {t.rich("noOldAccess", {
                link: (chunks) => (
                  <Link
                    href={props.supportHref ?? "/support"}
                    className="font-semibold text-brand-blue underline underline-offset-4"
                  >
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          ) : null}
        </form>
      ) : (
        <ErrorNotice error={error} />
      )}

      {result ? (
        <p
          id={`${id}-result`}
          tabIndex={-1}
          role="status"
          className="mt-3 rounded-md border border-brand-green bg-tint-green p-3 text-sm text-green-ink focus:outline-none"
        >
          {result === "changed_email"
            ? t("results.changed_email", { destination: changedTo ?? "" })
            : t(`results.${result}` as "results.google")}
        </p>
      ) : null}

      <h2 className="mt-5 text-base font-bold text-ink md:mt-8 md:text-lg">
        {t("sectionMessages")}
      </h2>
      <div className="mt-3 flex items-start gap-3">
        <input
          id={`${id}-marketing`}
          type="checkbox"
          checked={marketing}
          disabled={pending}
          onChange={(event) => toggleMarketing(event.target.checked)}
          className="mt-0.5 size-6 shrink-0 cursor-pointer accent-brand-blue"
        />
        <label htmlFor={`${id}-marketing`} className="cursor-pointer text-sm text-ink">
          {t("marketing")}
        </label>
      </div>
      {marketingSaved ? (
        <p role="status" className="mt-2 text-sm text-green-ink">
          {t("marketingSaved")}
        </p>
      ) : null}
    </div>
  );
}
