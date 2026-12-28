"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { fullNameSchema } from "@acurexpress/core";
import { ErrorNotice, SubmitButton, inputClass } from "@acurexpress/ui/auth";
import { continueAfterSignIn } from "@/lib/continue";
import { finishPartnerSignup } from "../actions";

/** Partner Finish sign-up: 18+ and Terms (required) and the name. No marketing box (P17). */
export function FinishForm({
  defaultName = "",
  next = "/onboarding/start",
}: {
  defaultName?: string;
  next?: string;
}) {
  const t = useTranslations("auth.finish");
  const tPending = useTranslations("authUi.pending");
  const id = useId();
  const locale = useLocale();
  const [name, setName] = useState(defaultName);
  const [terms, setTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = fullNameSchema.safeParse(name);
    if (!parsed.success) return setError("invalid_name");
    if (!terms) return setError("terms_required");
    startTransition(async () => {
      const result = await finishPartnerSignup({ fullName: parsed.data, acceptTerms: true });
      if (result.ok) continueAfterSignIn(next, locale);
      else setError(result.issue ?? result.error);
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <label htmlFor={`${id}-name`} className="block text-sm font-semibold text-ink">
        {t("nameLabel")}
      </label>
      <input
        id={`${id}-name`}
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          setError(null);
        }}
        autoComplete="name"
        aria-describedby={`${id}-hint ${id}-error`}
        aria-invalid={error === "invalid_name"}
        className={`${inputClass} mt-1`}
      />
      <p id={`${id}-hint`} className="mt-1 text-sm text-muted">
        {t("nameHint")}
      </p>
      <label className="mt-3 flex min-h-11 items-start gap-3 text-sm text-body md:mt-4">
        <input
          type="checkbox"
          checked={terms}
          onChange={(event) => setTerms(event.target.checked)}
          className="mt-1 size-5"
        />
        <span>
          {t.rich("terms", {
            terms: (chunks) => (
              <a
                href="/legal/terms"
                target="_blank"
                rel="noopener"
                className="font-semibold text-brand-blue underline"
              >
                {chunks}
              </a>
            ),
            privacy: (chunks) => (
              <a
                href="/legal/privacy"
                target="_blank"
                rel="noopener"
                className="font-semibold text-brand-blue underline"
              >
                {chunks}
              </a>
            ),
          })}{" "}
          <span className="sr-only">{t("newTab")}</span>
        </span>
      </label>
      <ErrorNotice id={`${id}-error`} error={error} />
      <SubmitButton pending={pending} pendingLabel={tPending("saving")} disabled={!terms}>
        {t("submit")}
      </SubmitButton>
    </form>
  );
}
