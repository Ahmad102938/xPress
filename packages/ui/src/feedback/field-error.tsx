"use client";

import { useEffect, useRef } from "react";
import { CircleAlert } from "lucide-react";
import { cn } from "../lib/utils";

/**
 * Field-level error: icon + text under the field, tied to the input with aria-describedby (the
 * input also gets aria-invalid). Pair with `invalidFieldClass` on the input for the red border and
 * soft red ring. Colour is never the only signal: the icon and message always show.
 */
export const invalidFieldClass =
  "aria-[invalid=true]:border-error aria-[invalid=true]:bg-[#fffafa] aria-[invalid=true]:ring-4 aria-[invalid=true]:ring-error/15 aria-[invalid=true]:focus-visible:border-error aria-[invalid=true]:focus-visible:ring-error/25";

export function FieldError({
  id,
  children,
  className,
}: {
  id: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p
      id={id}
      className={cn("mt-1.5 flex items-start gap-1.5 text-sm font-medium text-error", className)}
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/**
 * Error summary at the top of a form after a failed submit. Takes focus when it appears; each item
 * jumps to its field (scrolls, focuses, and the field shows its own message).
 */
export function ErrorSummary({
  title,
  items,
  className,
  focusOnShow = true,
}: {
  title: string;
  items: { id?: string; message: string; href?: string }[];
  className?: string;
  focusOnShow?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const count = items.length;
  useEffect(() => {
    if (count > 0 && focusOnShow) ref.current?.focus();
  }, [count, focusOnShow]);
  if (count === 0) return null;
  return (
    <div
      ref={ref}
      role="alert"
      tabIndex={-1}
      className={cn(
        "rounded-2xl border border-[#f5b5b5] bg-[#fef2f2] p-4 text-[#7f1d1d] outline-none focus-visible:ring-2 focus-visible:ring-error",
        className,
      )}
    >
      <p className="flex items-center gap-2 font-bold">
        <CircleAlert aria-hidden="true" className="size-5 shrink-0" />
        {title}
      </p>
      <ul className="mt-2 grid gap-1 pl-7 text-sm">
        {items.map((item, i) => (
          <li key={`${item.id ?? item.href ?? ""}-${i}`} className="list-disc">
            {item.id || item.href ? (
              <a
                href={item.href ?? `#${item.id}`}
                onClick={(e) => {
                  if (!item.id) return;
                  const field = document.getElementById(item.id);
                  if (!field) return;
                  e.preventDefault();
                  field.scrollIntoView({ block: "center", behavior: "smooth" });
                  field.focus({ preventScroll: true });
                }}
                className="font-medium underline underline-offset-4 hover:no-underline"
              >
                {item.message}
              </a>
            ) : (
              item.message
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Inline callout for an error tied to one card or panel (an upload, a decision): icon, optional
 * title and text in a soft tinted box. role="alert" so it is announced when it appears.
 */
const CALLOUT = {
  error: { box: "border-[#f5b5b5] bg-[#fef2f2] text-[#7f1d1d]", icon: "text-error" },
  warning: { box: "border-[#f3d8a0] bg-warning-bg text-[#7c3d06]", icon: "text-warning" },
  info: { box: "border-[#bfd3fe] bg-tint-blue-soft text-deep-blue", icon: "text-brand-blue" },
} as const;

export function InlineAlert({
  variant = "error",
  title,
  children,
  className,
  action,
}: {
  variant?: keyof typeof CALLOUT;
  title?: string;
  children?: React.ReactNode;
  className?: string;
  action?: React.ReactNode;
}) {
  const c = CALLOUT[variant];
  return (
    <div
      role="alert"
      className={cn("flex items-start gap-2.5 rounded-xl border p-3 text-sm", c.box, className)}
    >
      <CircleAlert aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", c.icon)} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? "mt-0.5" : undefined}>{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}
