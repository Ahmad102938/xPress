"use client";

import { useId } from "react";
import { CircleAlert, Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn, invalidFieldClass } from "@acurexpress/ui";
import { useNotConnected } from "../not-connected";

/**
 * Form primitives for the portal: visible labels, hints, inline errors wired with aria-describedby,
 * 44px+ targets, 16px text on phones (no iOS zoom). No network: forms submit through notConnected().
 */
export const inputClass = `block min-h-11 w-full rounded-lg border border-input bg-panel px-3 text-base text-ink pointer-fine:min-h-10 pointer-fine:text-sm placeholder:text-muted focus-visible:border-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue/30 focus-visible:outline-none disabled:bg-page disabled:text-body ${invalidFieldClass}`;

export function Field({
  label,
  hint,
  error,
  required,
  optionalLabel,
  counter,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  optionalLabel?: string;
  counter?: string;
  children: (ids: {
    id: string;
    describedBy: string | undefined;
    invalid: boolean;
  }) => React.ReactNode;
  className?: string;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("min-w-0", className)}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-semibold text-ink">
          {label}
          {required && (
            <span aria-hidden="true" className="text-error">
              {" "}
              *
            </span>
          )}
          {optionalLabel && <span className="font-normal text-body"> ({optionalLabel})</span>}
        </label>
        {counter && (
          <span aria-live="polite" className="text-xs text-body tabular-nums">
            {counter}
          </span>
        )}
      </div>
      {children({ id, describedBy, invalid: !!error })}
      {hint && (
        <p id={hintId} className="mt-1 text-xs text-body">
          {hint}
        </p>
      )}
      {error && (
        <p
          id={errorId}
          className="mt-1 flex items-start gap-1.5 text-[13px] font-medium text-error"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  labelledBy,
  disabled,
  size = "md",
  ...rest
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  labelledBy?: string;
  disabled?: boolean;
  size?: "md" | "sm";
} & Omit<React.ComponentPropsWithRef<"button">, "onChange">) {
  // Extra props (P1) let the switch be a dialog trigger (asChild): their onClick runs first.
  return (
    <button
      {...rest}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-labelledby={labelledBy}
      disabled={disabled}
      onClick={(event) => {
        rest.onClick?.(event);
        onChange(!checked);
      }}
      className="group -my-1.5 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span
        aria-hidden="true"
        className={cn(
          "relative inline-flex items-center rounded-full transition-colors motion-reduce:transition-none",
          size === "md" ? "h-5 w-9" : "h-4 w-7",
          checked ? "bg-brand-green" : "bg-line-strong",
        )}
      >
        <span
          className={cn(
            "absolute rounded-full bg-white shadow transition-transform motion-reduce:transition-none",
            size === "md" ? "left-0.5 size-4" : "left-0.5 size-3",
            checked && (size === "md" ? "translate-x-4" : "translate-x-3"),
          )}
        />
      </span>
    </button>
  );
}

/** Read-only verified value with a lock and "Request change" (notConnected). */
export function LockedField({
  label,
  value,
  className,
}: {
  label: string;
  value: string;
  className?: string;
}) {
  const t = useTranslations("portal.ui");
  const id = useId();
  return (
    <div className={cn("min-w-0", className)}>
      <p id={`${id}-l`} className="mb-1.5 text-[13px] font-semibold text-ink">
        {label}
      </p>
      <div
        aria-labelledby={`${id}-l`}
        role="group"
        className="flex min-h-11 items-center gap-2 rounded-lg border border-line bg-page px-3 text-base text-ink pointer-fine:min-h-10 pointer-fine:text-sm"
      >
        <Lock aria-hidden="true" className="size-4 shrink-0 text-body" />
        <span className="min-w-0 flex-1 break-words">{value || "—"}</span>
        <span className="sr-only">{t("locked")}</span>
      </div>
    </div>
  );
}

export function RequestChangeButton({ label }: { label?: string }) {
  const t = useTranslations("portal.ui");
  const notConnected = useNotConnected();
  return (
    <button
      type="button"
      onClick={notConnected}
      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-brand-blue hover:bg-tint-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none pointer-fine:min-h-10"
    >
      {label ?? t("requestChange")}
    </button>
  );
}

/** Error summary at the top of a form after a failed submit; focusable and announced. */
export function ErrorSummary({
  errors,
  title,
}: {
  errors: { field: string; message: string }[];
  title: string;
}) {
  if (errors.length === 0) return null;
  return (
    <div
      role="alert"
      tabIndex={-1}
      className="rounded-xl border border-danger-line bg-danger-bg p-4 text-danger-ink"
    >
      <p className="flex items-center gap-2 font-bold">
        <CircleAlert aria-hidden="true" className="size-5" />
        {title}
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-6 text-sm">
        {errors.map((e) => (
          <li key={e.field}>{e.message}</li>
        ))}
      </ul>
    </div>
  );
}
