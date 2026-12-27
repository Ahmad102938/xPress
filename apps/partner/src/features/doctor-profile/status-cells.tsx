"use client";

import { useSyncExternalStore } from "react";
import { CircleAlert, CircleCheck, CircleMinus, Clock, Info, PauseCircle } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { istDate, verificationPeriod } from "@acurexpress/core";
import {
  cn,
  Popover,
  PopoverContent,
  PopoverTrigger,
  RegisteredBadge,
  VerifiedBadge,
} from "@acurexpress/ui";
import { initialsOf } from "@/features/portal-shell/types";
import { StatusCell, StatusStrip } from "@/features/portal-shell/ui/status-strip";
import { AgreementUpload } from "./credential-changes";
import type { DoctorProfileData } from "./data";

/** Today in IST on the client; null on the server, so the server and the first client render agree. */
const noSubscribe = () => () => {};
function useIstToday(): string | null {
  return useSyncExternalStore(
    noSubscribe,
    () => istDate(new Date()),
    () => null,
  );
}

/**
 * UI-R1 (docs/specs/partner-ui-r1-doctor-profile.md §7, §9): identity, verification, bookings and agreement in one
 * card. Every fact here appears once on the page (the preview is a picture of the public card). Display only.
 */
export function DoctorStatusStrip({
  workspaceId,
  data,
}: {
  workspaceId: string;
  data: DoctorProfileData;
}) {
  const t = useTranslations("portal.doctorProfile.strip");
  const tV = useTranslations("portal.doctorVerification");
  return (
    <StatusStrip label={t("label")}>
      <StatusCell title={t("doctor")}>
        <div className="flex min-w-0 gap-3">
          <span
            aria-hidden="true"
            className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-base font-bold text-brand-blue"
          >
            {initialsOf(data.fullName) || "·"}
          </span>
          <div className="grid min-w-0 gap-1">
            <p className="text-base leading-snug font-semibold break-words text-ink">
              {data.fullName}
            </p>
            {(data.speciality || data.qualifications) && (
              <p className="text-sm break-words text-body">
                {[data.speciality, data.qualifications].filter(Boolean).join(" · ")}
              </p>
            )}
            <span className="w-fit rounded-md bg-page px-2 py-0.5 text-xs font-medium tracking-wide text-ink">
              {t("reference", { reference: data.reference })}
            </span>
          </div>
        </div>
      </StatusCell>
      <StatusCell title={t("verification")}>
        <VerificationState data={data} />
      </StatusCell>
      <StatusCell title={t("bookings")}>
        <div className="flex items-start gap-2">
          <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
            {data.bookingEnabled ? (
              <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-brand-green" />
            ) : (
              <CircleMinus aria-hidden="true" className="size-4 shrink-0 text-body" />
            )}
            {data.bookingEnabled ? tV("bookingsOn") : tV("bookingsOff")}
          </p>
          <Popover>
            <PopoverTrigger
              aria-label={tV("bookingsInfoLabel")}
              className="-my-3 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-body hover:bg-page hover:text-ink focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
            >
              <Info aria-hidden="true" className="size-4" />
            </PopoverTrigger>
            <PopoverContent className="max-w-72 text-sm text-ink">
              {tV("bookingsInfo")}
            </PopoverContent>
          </Popover>
        </div>
      </StatusCell>
      <StatusCell title={t("agreement")}>
        <AgreementUpload workspaceId={workspaceId} uploadedOn={data.agreementUploadedOn} />
      </StatusCell>
    </StatusStrip>
  );
}

const BAR = { ok: "bg-brand-green", soon: "bg-warning", expired: "bg-danger" } as const;

/** The verification cell (§9): state from the database; months left and the bar computed from its dates. */
function VerificationState({ data }: { data: DoctorProfileData }) {
  const t = useTranslations("portal.doctorVerification");
  const format = useFormatter();
  const today = useIstToday();
  const v = data.verification;
  const date = (d: string) => format.dateTime(new Date(d), { dateStyle: "medium" });
  const period =
    v.validUntil && today ? verificationPeriod(v.validUntil, today, v.verifiedOn) : null;

  if (v.state === "verified" && v.validUntil) {
    const tone = period?.tone === "soon" ? "soon" : "ok";
    return (
      <div className="grid gap-2">
        <VerifiedBadge />
        {tone === "soon" && (
          <p className="flex items-center gap-1.5 text-sm font-semibold text-warning">
            <Clock aria-hidden="true" className="size-4 shrink-0" />
            {t("renewSoon")}
          </p>
        )}
        <p className="text-sm text-ink">{t("validUntil", { date: date(v.validUntil) })}</p>
        {/* Reserved height: the bar and the count appear after mount without moving anything. */}
        <div className="grid min-h-9 gap-1.5">
          {period && (
            <>
              <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-line">
                <div
                  className={cn("h-full rounded-full", BAR[tone])}
                  style={{ width: `${Math.max(4, Math.round(period.remaining * 100))}%` }}
                />
              </div>
              <p
                className={cn(
                  "text-xs",
                  tone === "soon" ? "font-semibold text-warning" : "text-body",
                )}
              >
                {period.monthsLeft > 0
                  ? t("monthsLeft", { count: period.monthsLeft })
                  : t("daysLeft", { count: Math.max(0, period.daysLeft) })}
              </p>
            </>
          )}
        </div>
        {tone === "soon" && <p className="text-xs text-body">{t("renewHint")}</p>}
      </div>
    );
  }
  if (v.state === "expired") {
    return (
      <div className="grid gap-2">
        <RegisteredBadge />
        <p className="flex items-center gap-1.5 text-sm font-semibold text-danger-ink">
          <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
          {v.validUntil ? t("expiredOn", { date: date(v.validUntil) }) : t("states.expired")}
        </p>
        <div aria-hidden="true" className="h-1.5 rounded-full bg-danger" />
        <p className="text-xs text-body">{t("explain.expired")}</p>
      </div>
    );
  }
  if (v.state === "checks_lapsed" || v.state === "credentials_changed") {
    return (
      <div className="grid gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-warning">
          <PauseCircle aria-hidden="true" className="size-4 shrink-0" />
          {t(`states.${v.state}`)}
        </p>
        <p className="text-xs text-body">{t(`explain.${v.state}`)}</p>
      </div>
    );
  }
  return (
    <div className="grid gap-2">
      <RegisteredBadge />
      {v.state === "revoked" && (
        <p className="text-sm font-semibold text-ink">{t("states.revoked")}</p>
      )}
      {v.state === "revoked" && v.revokeReason && (
        <p className="text-sm text-ink">{t("reason", { reason: v.revokeReason })}</p>
      )}
      <p className="text-xs text-body">
        {t(`explain.${v.state === "revoked" ? "revoked" : "registered"}`)}
      </p>
    </div>
  );
}
