"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { maskEmail, maskPhone, type AuthMethodId } from "@acurexpress/core";
import { Button } from "@acurexpress/ui";
import {
  EmailStep,
  ErrorNotice,
  GoogleButton,
  OtpStep,
  PhoneStep,
  StepUpStep,
  TurnstileWidget,
  isCaptchaEnabled,
  type StepUpOptions,
} from "@acurexpress/ui/auth";
import {
  completeStepUp,
  sendEmailCode,
  sendPhoneCode,
  sendStepUpEmailCode,
  signOut,
  startGoogle,
  verifyCode,
  verifyStepUpEmailCode,
} from "../actions";
import { useRouter } from "@/i18n/navigation";
import { continueAfterSignIn } from "@/lib/continue";

type Step =
  | { kind: "choose" }
  | { kind: "email" }
  | { kind: "phone" }
  | { kind: "otp"; channel: "email" | "phone"; destination: string; stepUp?: boolean }
  | { kind: "step_up" };

/**
 * Partner sign-in orchestrator (docs/specs/partner-t5-screens.md §6): Google first, then email, then
 * phone (each only when enabled). After a successful sign-in the browser goes to /auth/continue,
 * which runs the gate and sends the user to their destination. No message tells a new account from
 * an existing one.
 */
export function SignInPanel({
  methods,
  next,
  stepUp,
}: {
  methods: readonly AuthMethodId[];
  next: string;
  stepUp?: StepUpOptions;
}) {
  const t = useTranslations("auth");
  const locale = useLocale();
  const [step, setStep] = useState<Step>(stepUp ? { kind: "step_up" } : { kind: "choose" });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const proceed = () => continueAfterSignIn(next, locale);
  const run = (task: () => Promise<{ ok: boolean; error?: string }>, then?: () => void) =>
    startTransition(async () => {
      setError(null);
      const result = await task();
      if (result.ok) then?.();
      else setError(result.error ?? "unavailable");
    });

  if (methods.length === 0) return <p className="text-body">{t("noMethods")}</p>;

  const captchaToken = captcha ?? undefined;
  const captchaWidget = isCaptchaEnabled() ? (
    <TurnstileWidget onToken={setCaptcha} locale={locale} />
  ) : null;

  if (step.kind === "step_up" && stepUp) {
    return (
      <section aria-labelledby="step-up-title">
        <h2 id="step-up-title" className="text-xl font-bold text-ink">
          {t("stepUpTitle")}
        </h2>
        <p className="mt-1 text-body">{t("stepUpSubtitle")}</p>
        <StepUpStep
          options={stepUp}
          pending={pending}
          error={error}
          onSendEmail={() =>
            run(sendStepUpEmailCode, () =>
              setStep({
                kind: "otp",
                channel: "email",
                destination: stepUp.maskedEmail ?? "",
                stepUp: true,
              }),
            )
          }
          onGoogle={() =>
            run(async () => {
              const result = await startGoogle({ next });
              if ("url" in result) window.location.assign(result.url);
              return result;
            })
          }
          onConfirmOwner={() => run(completeStepUp, proceed)}
          onNotMine={() => run(signOut, () => router.replace("/"))}
        />
      </section>
    );
  }

  if (step.kind === "otp") {
    const masked = step.stepUp
      ? step.destination
      : step.channel === "email"
        ? maskEmail(step.destination)
        : maskPhone(step.destination);
    return (
      <section aria-labelledby="otp-title">
        <h2 id="otp-title" className="text-xl font-bold text-ink">
          {t("otpTitle")}
        </h2>
        <OtpStep
          maskedDestination={masked}
          pending={pending}
          error={error}
          notice={notice}
          onVerify={(code) =>
            run(
              () =>
                step.stepUp
                  ? verifyStepUpEmailCode({ code })
                  : verifyCode({ channel: step.channel, destination: step.destination, code }),
              proceed,
            )
          }
          onResend={() =>
            run(
              () =>
                step.stepUp
                  ? sendStepUpEmailCode()
                  : step.channel === "email"
                    ? sendEmailCode({ email: step.destination, captchaToken })
                    : sendPhoneCode({ phone: step.destination, captchaToken }),
              () => setNotice(t("resent")),
            )
          }
          onChangeDestination={step.stepUp ? undefined : () => setStep({ kind: step.channel })}
        />
      </section>
    );
  }

  if (step.kind === "email" || step.kind === "phone") {
    const channel = step.kind;
    const Entry = channel === "email" ? EmailStep : PhoneStep;
    return (
      <section>
        <p className="text-body">{channel === "email" ? t("emailSubtitle") : t("phoneSubtitle")}</p>
        <Entry
          pending={pending}
          error={error}
          onSubmit={(destination) =>
            run(
              () =>
                channel === "email"
                  ? sendEmailCode({ email: destination, captchaToken })
                  : sendPhoneCode({ phone: destination, captchaToken }),
              () => setStep({ kind: "otp", channel, destination }),
            )
          }
        >
          {captchaWidget}
        </Entry>
        <Button
          type="button"
          variant="ghost"
          className="mt-2 min-h-11"
          onClick={() => setStep({ kind: "choose" })}
        >
          {t("back")}
        </Button>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {methods.includes("google") && (
        <GoogleButton
          pending={pending}
          onClick={() =>
            run(async () => {
              const result = await startGoogle({ next });
              if ("url" in result) window.location.assign(result.url);
              return result;
            })
          }
        />
      )}
      {methods.includes("google") && (methods.includes("email") || methods.includes("phone")) && (
        <p className="text-center text-sm text-muted">{t("or")}</p>
      )}
      {methods.includes("email") && (
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="w-full"
          onClick={() => setStep({ kind: "email" })}
        >
          {t("useEmail")}
        </Button>
      )}
      {methods.includes("phone") && (
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="w-full"
          onClick={() => setStep({ kind: "phone" })}
        >
          {t("usePhone")}
        </Button>
      )}
      <ErrorNotice error={error} />
    </div>
  );
}
