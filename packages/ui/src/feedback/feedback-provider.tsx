"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import {
  CircleAlert,
  CircleCheck,
  CircleX,
  Info,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { AlertDialog as AlertPrimitive, Toast as ToastPrimitive } from "radix-ui";
import { cn } from "../lib/utils";
import { DevDetailsPanel, hasDetails, type DevDetails } from "./dev-details";

/**
 * App-wide feedback (one provider per app, in the root layout):
 *  - toast(): short, non-blocking messages (saved, sent, upload failed, offline + Retry). Polite
 *    live region; errors stay longer and pause on hover or focus (radix Toast).
 *  - showError(): a blocking dialog for problems the user must act on (session expired, service
 *    down). Focus is trapped and returns to where it was.
 * Both can carry DevDetails, shown only when `showDevDetails` is true (never in production).
 * Every message has an icon AND text; colour is never the only signal. No strings live here:
 * callers pass translated text.
 */
export type FeedbackVariant = "success" | "error" | "warning" | "info";

export interface ToastInput {
  variant?: FeedbackVariant;
  title: string;
  description?: string;
  action?: { label: string; onAction: () => void };
  /** Milliseconds; default 5 s, errors 10 s. */
  duration?: number;
  details?: DevDetails | null;
}

export interface ErrorDialogInput {
  title: string;
  description?: string;
  primary?: { label: string; onAction: () => void };
  /** Label for the dismiss button (default: the shared "Close"). */
  dismissLabel?: string;
  details?: DevDetails | null;
}

interface FeedbackApi {
  toast: (input: ToastInput) => void;
  showError: (input: ErrorDialogInput) => void;
  showDevDetails: boolean;
}

const FeedbackContext = createContext<FeedbackApi | null>(null);

const STYLE: Record<FeedbackVariant, { icon: LucideIcon; box: string; iconClass: string }> = {
  success: { icon: CircleCheck, box: "border-[#bbe5c8]", iconClass: "text-brand-green" },
  error: { icon: CircleX, box: "border-[#f5b5b5]", iconClass: "text-error" },
  warning: { icon: TriangleAlert, box: "border-[#f3d8a0]", iconClass: "text-warning" },
  info: { icon: Info, box: "border-[#bfd3fe]", iconClass: "text-brand-blue" },
};

type Item = ToastInput & { id: number; open: boolean };

export function FeedbackProvider({
  children,
  showDevDetails = false,
}: {
  children: React.ReactNode;
  showDevDetails?: boolean;
}) {
  const t = useTranslations("feedback");
  const [toasts, setToasts] = useState<Item[]>([]);
  const [dialog, setDialog] = useState<ErrorDialogInput | null>(null);

  const toast = useCallback((input: ToastInput) => {
    setToasts((list) => [
      ...list.slice(-3),
      { ...input, id: Date.now() + Math.random(), open: true },
    ]);
  }, []);
  const showError = useCallback((input: ErrorDialogInput) => setDialog(input), []);
  const api = useMemo(
    () => ({ toast, showError, showDevDetails }),
    [toast, showError, showDevDetails],
  );

  return (
    <FeedbackContext.Provider value={api}>
      {children}
      {/*
        The toasts live in their own radix provider BESIDE the page, never around it: radix updates
        its provider state after mount (viewport registration), and wrapping the page would push
        that update into still-streaming Suspense boundaries, forcing them to re-render on the
        client before hydration (seen as duplicated forms during load).
      */}
      <ToastPrimitive.Provider swipeDirection="right" label={t("region")}>
        {toasts.map((item) => {
          const variant = item.variant ?? "info";
          const s = STYLE[variant];
          const Icon = s.icon;
          return (
            <ToastPrimitive.Root
              key={item.id}
              open={item.open}
              type={variant === "error" ? "foreground" : "background"}
              duration={item.duration ?? (variant === "error" ? 10_000 : 5_000)}
              onOpenChange={(open) => {
                if (!open) setToasts((list) => list.filter((x) => x.id !== item.id));
              }}
              className={cn(
                "pointer-events-auto relative flex w-full gap-3 rounded-2xl border bg-panel p-4 pr-12 text-left shadow-[0_12px_32px_rgb(15_27_51/0.16)]",
                "data-[state=open]:motion-safe:animate-in data-[state=open]:motion-safe:fade-in-0 data-[state=open]:motion-safe:slide-in-from-top-2",
                "data-[state=closed]:motion-safe:animate-out data-[state=closed]:motion-safe:fade-out-0",
                "data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)]",
                s.box,
              )}
            >
              <Icon aria-hidden="true" className={cn("mt-0.5 size-5 shrink-0", s.iconClass)} />
              <div className="min-w-0 flex-1">
                <ToastPrimitive.Title className="font-semibold text-ink">
                  <span className="sr-only">{t(`variants.${variant}`)}: </span>
                  {item.title}
                </ToastPrimitive.Title>
                {item.description && (
                  <ToastPrimitive.Description className="mt-0.5 text-sm text-body">
                    {item.description}
                  </ToastPrimitive.Description>
                )}
                {item.action && (
                  <ToastPrimitive.Action asChild altText={item.action.label}>
                    <button
                      type="button"
                      onClick={item.action.onAction}
                      className="mt-2 inline-flex min-h-9 items-center rounded-lg bg-tint-blue px-3 text-sm font-semibold text-deep-blue hover:bg-[#dbe7ff] focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                    >
                      {item.action.label}
                    </button>
                  </ToastPrimitive.Action>
                )}
                {showDevDetails && hasDetails(item.details) && (
                  <DevDetailsPanel details={item.details} />
                )}
              </div>
              <ToastPrimitive.Close
                aria-label={t("dismiss")}
                className="absolute top-2 right-2 inline-flex size-9 items-center justify-center rounded-lg text-body hover:bg-page focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
              >
                <X aria-hidden="true" className="size-4" />
              </ToastPrimitive.Close>
            </ToastPrimitive.Root>
          );
        })}
        <ToastPrimitive.Viewport className="fixed top-3 right-3 left-3 z-[100] m-0 flex max-h-dvh list-none flex-col gap-2 outline-none sm:top-4 sm:right-4 sm:left-auto sm:w-[400px]" />
      </ToastPrimitive.Provider>

      <AlertPrimitive.Root open={!!dialog} onOpenChange={(open) => !open && setDialog(null)}>
        <AlertPrimitive.Portal>
          <AlertPrimitive.Overlay className="fixed inset-0 z-[90] bg-ink/50 motion-safe:transition-opacity" />
          <AlertPrimitive.Content className="fixed top-1/2 left-1/2 z-[95] max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-line bg-panel p-6 shadow-xl outline-none">
            {dialog && (
              <>
                <span
                  aria-hidden="true"
                  className="inline-flex size-12 items-center justify-center rounded-2xl bg-[#fdecec] text-error"
                >
                  <CircleAlert className="size-6" />
                </span>
                <AlertPrimitive.Title className="mt-4 text-xl font-bold text-ink">
                  {dialog.title}
                </AlertPrimitive.Title>
                {dialog.description ? (
                  <AlertPrimitive.Description className="mt-2 text-base text-body">
                    {dialog.description}
                  </AlertPrimitive.Description>
                ) : (
                  <AlertPrimitive.Description className="sr-only">
                    {dialog.title}
                  </AlertPrimitive.Description>
                )}
                {showDevDetails && hasDetails(dialog.details) && (
                  <DevDetailsPanel details={dialog.details} />
                )}
                <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <AlertPrimitive.Cancel className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-panel px-4 font-semibold text-ink hover:bg-page focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none">
                    {dialog.dismissLabel ?? t("close")}
                  </AlertPrimitive.Cancel>
                  {dialog.primary && (
                    <AlertPrimitive.Action
                      onClick={dialog.primary.onAction}
                      className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand-blue px-4 font-semibold text-white hover:bg-deep-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none"
                    >
                      {dialog.primary.label}
                    </AlertPrimitive.Action>
                  )}
                </div>
              </>
            )}
          </AlertPrimitive.Content>
        </AlertPrimitive.Portal>
      </AlertPrimitive.Root>
    </FeedbackContext.Provider>
  );
}

/** Use inside FeedbackProvider. Outside one (tests, isolated widgets) it is a safe no-op. */
export function useFeedback(): FeedbackApi {
  return useContext(FeedbackContext) ?? NOOP;
}

const NOOP: FeedbackApi = { toast: () => {}, showError: () => {}, showDevDetails: false };
