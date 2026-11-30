"use client";

import { useState, useTransition } from "react";
import { ArrowLeft, Info, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { maskEmail } from "@acurexpress/core";
import { EmailStep, OtpStep, TurnstileWidget, isCaptchaEnabled } from "@acurexpress/ui/auth";
import { sendStaffCode, verifyStaffCode } from "../actions";
import { hardNavigate } from "@/lib/hard-navigate";

/**
 * Staff sign-in (docs/specs/admin-foundation.md §9.1): email, then code. The "sent" message is the
 * same whether or not the email belongs to staff. The h1 stays "Staff sign in" on both steps.
 */
export function LoginPanel() {
  const t = useTranslations("login");
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const send = (destination: string, then?: () => void) =>
    start(async () => {
      setError(null);
      const result = await sendStaffCode({
        email: destination,
        ...(captcha ? { captchaToken: captcha } : {}),
      });
      if (result.status === "sent") {
        setEmail(destination);
        then?.();
      } else setError(result.status);
    });

  const reset = () => {
    setEmail(null);
    setError(null);
    setNotice(null);
  };

  if (email) {
    return (
      <section aria-labelledby="code-title">
        <button
          type="button"
          onClick={reset}
          className="-ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 font-semibold text-brand-blue hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t("back")}
        </button>
        <h1 className="mt-3 text-sm font-semibold tracking-wide text-body uppercase">
          {t("title")}
        </h1>
        <h2 id="code-title" className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          {t("codeTitle")}
        </h2>
        <p role="status" className="mt-2 text-body">
          {t("sent")}
        </p>
        <OtpStep
          maskedDestination={maskEmail(email)}
          pending={pending}
          error={error}
          notice={notice}
          onVerify={(code) =>
            start(async () => {
              setError(null);
              const result = await verifyStaffCode({ email, code });
              if (result.ok) hardNavigate(result.next);
              else setError(result.error);
            })
          }
          onResend={() => send(email, () => setNotice(t("resent")))}
          onChangeDestination={reset}
        />
      </section>
    );
  }

  return (
    <section>
      <span
        aria-hidden="true"
        className="inline-flex size-14 items-center justify-center rounded-2xl bg-tint-blue text-brand-blue"
      >
        <ShieldCheck className="size-7" />
      </span>
      <h1 className="mt-5 text-2xl font-bold tracking-tight text-ink sm:text-3xl">{t("title")}</h1>
      <p className="mt-2 text-body">{t("body")}</p>
      <EmailStep pending={pending} error={error} onSubmit={(destination) => send(destination)}>
        <p className="mt-2 flex items-start gap-1.5 text-sm text-body">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t("hint")}
        </p>
        {isCaptchaEnabled() ? <TurnstileWidget onToken={setCaptcha} locale="en" /> : null}
      </EmailStep>
    </section>
  );
}
