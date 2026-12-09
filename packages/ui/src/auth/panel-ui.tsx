"use client";

import { createContext, useContext, type ReactNode } from "react";
import { CircleAlert, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "../components/button";
import { invalidFieldClass } from "../feedback/field-error";
import { cn } from "../lib/utils";

/** Shared bits for the sign-in steps: the error notice and the full-width submit button. */

export type ErrorKey = string;

/**
 * Each site supplies its own error wording (docs/specs/partner-t5-screens.md §6, R08): the patient
 * and partner sites wrap their screens in this provider with a function from an error key to a
 * sentence. Without a provider the generic `authUi.errorFallback` text is shown.
 */
const ErrorTextContext = createContext<((key: ErrorKey) => string) | null>(null);

export function AuthErrorTextProvider({
  text,
  children,
}: {
  text: (key: ErrorKey) => string;
  children: ReactNode;
}) {
  return <ErrorTextContext.Provider value={text}>{children}</ErrorTextContext.Provider>;
}

/**
 * Announced to screen readers; never relies on colour alone: an alert icon, the message and a soft
 * red card. The live region stays mounted (empty) so the first error is announced.
 */
export function ErrorNotice({ id, error }: { id?: string; error: ErrorKey | null }) {
  const text = useContext(ErrorTextContext);
  const t = useTranslations("authUi");
  return (
    <div id={id} role="alert" aria-live="assertive" className={cn(error ? "mt-3" : "sr-only")}>
      {error ? (
        <p className="flex items-start gap-2.5 rounded-xl border border-[#f5b5b5] bg-[#fef2f2] p-3 text-sm font-medium text-[#7f1d1d]">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-error" />
          <span>{text ? text(error) : t("errorFallback")}</span>
        </p>
      ) : null}
    </div>
  );
}

export function SubmitButton({
  pending,
  pendingLabel,
  children,
  disabled,
}: {
  pending: boolean;
  pendingLabel: string;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Button
      type="submit"
      size="lg"
      className="mt-4 w-full"
      disabled={pending || disabled}
      aria-busy={pending}
    >
      {pending ? (
        <>
          <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          {pendingLabel}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

export const inputClass = `h-12 w-full rounded-md border border-input bg-panel px-3 text-base text-ink placeholder:text-muted focus-visible:border-brand-blue focus-visible:ring-4 focus-visible:ring-brand-blue/15 focus-visible:outline-none ${invalidFieldClass}`;
