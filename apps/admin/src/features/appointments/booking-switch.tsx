"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  PauseCircle,
  XCircle,
} from "lucide-react";
import { Button, cn } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { card } from "@/lib/ui";
import { setBookingOpen } from "./actions";

/**
 * What the card says overall. The admin app only knows two of the things patients need: the database
 * switch and its own FLAG_CLINIC_BOOKING. The patient and partner sites' flags live in their own
 * deployments and cannot be read from here, so the card says so instead of guessing.
 */
export type BookingSwitchState = "open" | "closed" | "blocked" | "mismatch";

export function bookingSwitchState(open: boolean, flagOn: boolean): BookingSwitchState {
  if (open) return flagOn ? "open" : "mismatch";
  return flagOn ? "closed" : "blocked";
}

/** Colour per state; every colour sits next to the state's own words and icon (never colour alone). */
const TONE = {
  open: {
    edge: "border-l-green-accent",
    head: "bg-tint-green",
    pill: "bg-green-ink text-white",
    icon: "text-green-ink",
    box: "border-green-accent/40 bg-tint-green",
  },
  closed: {
    edge: "border-l-brand-blue",
    head: "bg-tint-blue-soft",
    pill: "bg-deep-blue text-white",
    icon: "text-deep-blue",
    box: "border-brand-blue/30 bg-tint-blue-soft",
  },
  blocked: {
    edge: "border-l-amber",
    head: "bg-warning-bg",
    pill: "bg-amber text-on-amber",
    icon: "text-warning",
    box: "border-warning bg-warning-bg",
  },
  mismatch: {
    edge: "border-l-amber",
    head: "bg-warning-bg",
    pill: "bg-amber text-on-amber",
    icon: "text-warning",
    box: "border-warning bg-warning-bg",
  },
} as const;

const SUMMARY_ICON = {
  open: CheckCircle2,
  closed: PauseCircle,
  blocked: AlertTriangle,
  mismatch: AlertTriangle,
} as const;

/** C7a: the clinic booking switch (Super Admin). BP0a B10.2: database switch plus this app's flag, as steps. */
export function BookingSwitch({
  open,
  flagOn,
  local = false,
}: {
  open: boolean;
  flagOn: boolean;
  /** Development only: name the local env files as well as the hosting settings. */
  local?: boolean;
}) {
  const t = useTranslations("appointments.bookingSwitch");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const state = bookingSwitchState(open, flagOn);
  const Icon = SUMMARY_ICON[state];
  const hosted = t("whereHosted");

  const tone = TONE[state];

  // Collapsed when everything is fine; open by itself whenever something needs doing.
  return (
    <details
      open={state !== "open"}
      className={cn(card, "group overflow-hidden border-l-4", tone.edge)}
    >
      <summary
        className={cn(
          "flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 sm:px-5 [&::-webkit-details-marker]:hidden",
          "focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none focus-visible:ring-inset",
          tone.head,
        )}
      >
        <span
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-panel"
        >
          <CalendarClock className={cn("size-5", tone.icon)} />
        </span>
        <span className="min-w-0 flex-1">
          <h2 id="booking-switch-title" className="text-base font-bold text-ink sm:text-lg">
            {t("title")}
          </h2>
          <span className="block truncate text-sm text-body">{t(`summary.${state}.title`)}</span>
        </span>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold",
            tone.pill,
          )}
        >
          <Icon aria-hidden="true" className="size-3.5" />
          {t(`pill.${state}`)}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-5 shrink-0 text-body transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
        <span className="sr-only">{t("toggle")}</span>
      </summary>

      <div className="border-t border-line p-4 sm:p-5">
        <div className={cn("flex gap-3 rounded-lg border p-3", tone.box)}>
          <Icon aria-hidden="true" className={cn("mt-0.5 size-5 shrink-0", tone.icon)} />
          <div>
            <p className="text-sm text-ink">{t(`summary.${state}.body`)}</p>
          </div>
        </div>

        <p className="mt-3 text-sm font-semibold text-ink md:mt-4">{t("stepsIntro")}</p>
        <ol className="mt-2 space-y-3">
          <Step
            n={1}
            title={t("patientSite.title")}
            status={<Status kind="unknown" label={t("cannotCheck")} />}
          >
            {t("patientSite.how", { where: local ? t("whereLocalPatient") : hosted })}
          </Step>

          <Step
            n={2}
            title={t("partnerAdmin.title")}
            status={
              <span className="flex flex-wrap gap-x-3 gap-y-1">
                <Status
                  kind={flagOn ? "done" : "todo"}
                  label={t("thisAdmin", { state: flagOn ? t("on") : t("off") })}
                />
                <Status kind="unknown" label={t("partnerSite")} />
              </span>
            }
          >
            {t("partnerAdmin.how", { where: local ? t("whereLocalPartnerAdmin") : hosted })}
            {!flagOn && (
              <span className="mt-1 block font-semibold text-ink">{t("partnerAdmin.reload")}</span>
            )}
          </Step>

          <Step
            n={3}
            title={t("database.title")}
            status={
              <Status
                kind={open ? "done" : "todo"}
                label={open ? t("database.open") : t("database.closed")}
              />
            }
          >
            {state === "blocked"
              ? t("database.locked")
              : open
                ? t("database.howClose")
                : t("database.howOpen")}
            {state !== "blocked" && (
              <span className="mt-2 block">
                <ConfirmDialog
                  trigger={
                    <Button
                      type="button"
                      variant={open ? "outline" : "primary"}
                      className="min-h-11"
                    >
                      {open ? t("close") : t("open")}
                    </Button>
                  }
                  title={open ? t("closeTitle") : t("openTitle")}
                  body={open ? t("closeBody") : t("openBody")}
                  confirmLabel={open ? t("close") : t("open")}
                  pending={pending}
                  error={error}
                  onConfirm={(_r, close) =>
                    start(async () => {
                      const r = await setBookingOpen({ open: !open });
                      if (!r.ok)
                        return setError(r.error === "flag_off" ? t("flagOffError") : t("error"));
                      setError(null);
                      close();
                      router.refresh();
                    })
                  }
                />
              </span>
            )}
          </Step>
        </ol>
        <p className="mt-3 text-xs text-body md:mt-4">{t("footnote")}</p>
      </div>
    </details>
  );
}

function Step({
  n,
  title,
  status,
  children,
}: {
  n: number;
  title: string;
  status: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden="true"
        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-blue text-sm font-bold text-white"
      >
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink">
          <span className="sr-only">{`${n}. `}</span>
          {title}
        </p>
        <div className="mt-1 text-sm">{status}</div>
        <div className="mt-1 text-sm text-body">{children}</div>
      </div>
    </li>
  );
}

const STATUS_ICON = { done: CheckCircle2, todo: XCircle, unknown: CircleHelp } as const;

function Status({ kind, label }: { kind: keyof typeof STATUS_ICON; label: string }) {
  const Icon = STATUS_ICON[kind];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 font-medium",
        kind === "done" ? "text-green-ink" : kind === "todo" ? "text-error" : "text-body",
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {label}
    </span>
  );
}
