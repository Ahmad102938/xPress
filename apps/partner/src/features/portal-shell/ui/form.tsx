"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import type { ShopActionResult } from "@/features/shop/result";
import { useNotConnected } from "../not-connected";
import { ErrorSummary } from "./fields";
import { StickySaveBar } from "./save-bar";

/**
 * Form state for portal forms: values, dirty state, validation on submit, Discard. Submit never sends
 * anything: a valid form calls notConnected() (Seed 1). After a failed submit the error summary
 * takes focus (PortalForm watches `attempt`).
 */
export type FormError = { field: string; message: string };

/**
 * P1 (docs/specs/shop-partner-p1.md §14.4): with `onSave` a valid submit calls the server action. While it
 * runs `pending` is true; on success the loaded values become the saved ones (so `dirty` clears) and a
 * success toast shows; `invalid_field` puts the message on the form field named by `fieldNames`
 * (database column → form field); any other key shows the error toast with that key's message.
 * Without `onSave` nothing changes: a valid submit calls notConnected() (Seed 1).
 */
export interface PortalFormOptions<T> {
  onSave?: (values: T) => Promise<ShopActionResult>;
  fieldNames?: Record<string, string>;
  /** C11: a clearer message for a database field error on these form fields (else the generic one). */
  fieldMessages?: Record<string, string>;
}

export function usePortalForm<T>(
  initial: T,
  validate: (values: T) => FormError[] = () => [],
  options: PortalFormOptions<T> = {},
) {
  const [base, setBase] = useState(initial);
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<FormError[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const notConnected = useNotConnected();
  const tErr = useTranslations("portal.shop.errors");
  const { toast } = useFeedback();
  const { onSave, fieldNames, fieldMessages } = options;
  const dirty = JSON.stringify(values) !== JSON.stringify(base);
  const update = useCallback((patch: Partial<T>) => {
    setValues((v) => ({ ...v, ...patch }));
  }, []);
  const reset = useCallback(() => {
    setValues(base);
    setErrors([]);
    setSubmitted(false);
  }, [base]);
  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    const found = validate(values);
    setErrors(found);
    if (found.length) {
      setAttempt((n) => n + 1);
      return;
    }
    if (!onSave) {
      notConnected();
      return;
    }
    if (pending) return;
    const saving = values;
    setPending(true);
    void onSave(saving)
      .then((result) => {
        if (result.ok) {
          setBase(saving);
          setSubmitted(false);
          toast({ variant: "success", title: tErr("saved") });
          return;
        }
        if (result.error === "invalid_field" && result.field) {
          const field = fieldNames?.[result.field] ?? result.field;
          setErrors([{ field, message: fieldMessages?.[field] ?? tErr("invalid_field") }]);
          setAttempt((n) => n + 1);
          return;
        }
        const key = tErr.has(result.error as never) ? result.error : "unavailable";
        toast({ variant: "error", title: tErr("title"), description: tErr(key as never) });
      })
      .catch(() =>
        toast({ variant: "error", title: tErr("title"), description: tErr("unavailable") }),
      )
      .finally(() => setPending(false));
  };
  const errorFor = (field: string) =>
    submitted ? (errors.find((x) => x.field === field)?.message ?? null) : null;
  return {
    values,
    update,
    setValues,
    dirty,
    reset,
    onSubmit,
    errors,
    errorFor,
    submitted,
    attempt,
    pending,
  };
}

export function PortalForm({
  id,
  form,
  className,
  inlineActions,
  children,
}: {
  id: string;
  /** UI-R1: the form's own Save/Discard row; the sticky bar hides while it is on screen. */
  inlineActions?: React.RefObject<HTMLElement | null>;
  /** UI-R1: replaces the default bottom room for the sticky save bar (a page can reserve it itself). */
  className?: string;
  form: Pick<
    ReturnType<typeof usePortalForm>,
    "onSubmit" | "errors" | "submitted" | "dirty" | "reset" | "attempt"
  > & { pending?: boolean };
  children: React.ReactNode;
}) {
  const t = useTranslations("portal.ui");
  const summary = useRef<HTMLDivElement>(null);
  const { attempt, errors, submitted, onSubmit, dirty, reset, pending = false } = form;
  useEffect(() => {
    if (attempt > 0) summary.current?.querySelector<HTMLElement>("[role=alert]")?.focus();
  }, [attempt]);
  return (
    <form id={id} noValidate onSubmit={onSubmit} className={className ?? "pb-24 md:pb-20"}>
      <div ref={summary} className="empty:hidden">
        {submitted && <ErrorSummary title={t("errorSummary")} errors={errors} />}
      </div>
      {children}
      <StickySaveBar
        dirty={dirty}
        onDiscard={reset}
        formId={id}
        pending={pending}
        inlineActions={inlineActions}
      />
    </form>
  );
}
