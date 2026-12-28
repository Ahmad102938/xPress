"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import {
  ErrorNotice,
  OtpStep,
  SubmitButton,
  TurnstileWidget,
  isCaptchaEnabled,
} from "@acurexpress/ui/auth";
import { sendStaffReverifyCode, verifyStaffReverifyCode } from "../actions";
import { hardNavigate } from "@/lib/hard-navigate";

/** Re-verify page body (§9.2): send a code to your own email, enter it, go back to `next`. */
export function ReverifyPanel({ maskedEmail, next }: { maskedEmail: string; next: string }) {
  const t = useTranslations("reverify");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const send = () =>
    start(async () => {
      setError(null);
      const result = await sendStaffReverifyCode(captcha ? { captchaToken: captcha } : {});
      if (result.ok) setSent(true);
      else setError(result.error);
    });

  if (sent) {
    return (
      <OtpStep
        maskedDestination={maskedEmail}
        pending={pending}
        error={error}
        onVerify={(code) =>
          start(async () => {
            setError(null);
            const result = await verifyStaffReverifyCode({ code, next });
            if (result.ok) hardNavigate(result.next);
            else if (result.error === "mismatch") hardNavigate("/login");
            else setError(result.error);
          })
        }
        onResend={send}
      />
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      className="mt-3 md:mt-4"
    >
      {isCaptchaEnabled() ? <TurnstileWidget onToken={setCaptcha} locale="en" /> : null}
      <ErrorNotice error={error} />
      <SubmitButton pending={pending} pendingLabel={t("sending")}>
        {t("send")}
      </SubmitButton>
      <Button
        type="button"
        variant="ghost"
        className="mt-2 min-h-11 w-full"
        onClick={() => hardNavigate(next)}
      >
        {t("cancel")}
      </Button>
    </form>
  );
}
