"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { ErrorNotice, SubmitButton, inputClass } from "@acurexpress/ui/auth";
import { acceptInvitation } from "../actions";
import { hardNavigate } from "@/lib/hard-navigate";

/** First sign-in of an invitee: the name colleagues will see, then the invitation is accepted. */
export function WelcomeForm() {
  const t = useTranslations("welcome");
  const id = useId();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      setError("invalid_name");
      return;
    }
    start(async () => {
      setError(null);
      const result = await acceptInvitation({ displayName: trimmed });
      if (result.ok) hardNavigate("/");
      else setError(result.error);
    });
  }

  return (
    <form onSubmit={submit} noValidate className="mt-3 md:mt-4">
      <label htmlFor={`${id}-name`} className="block text-sm font-semibold">
        {t("nameLabel")}
      </label>
      <input
        id={`${id}-name`}
        name="displayName"
        autoComplete="name"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          if (error) setError(null);
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint ${id}-error`}
        className={`${inputClass} mt-1`}
      />
      <p id={`${id}-hint`} className="mt-1 text-sm text-muted">
        {t("nameHint")}
      </p>
      <ErrorNotice id={`${id}-error`} error={error} />
      <SubmitButton pending={pending} pendingLabel={t("pending")}>
        {t("submit")}
      </SubmitButton>
    </form>
  );
}
