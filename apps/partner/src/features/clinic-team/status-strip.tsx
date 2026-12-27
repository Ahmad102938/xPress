"use client";

import { useState } from "react";
import {
  BadgeCheck,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  Clock,
  ExternalLink,
  PauseCircle,
  TriangleAlert,
} from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn, useFeedback } from "@acurexpress/ui";
import { Link, useRouter } from "@/i18n/navigation";
import { workspaceHref } from "@/portal/nav";
import { reasonKey } from "@/features/portal-shell/directory-status-card";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { StatusCell, StatusStrip } from "@/features/portal-shell/ui/status-strip";
import type { ListingStatus } from "@/portal/listing-status";
import { setClinicPaused, submitClinicProfile } from "./actions";
import type { ClinicProfileData } from "./data";
import { LicenceAction } from "./registered-details";

/**
 * UI-R2 (docs/specs/partner-ui-r2-clinic.md §7): bookings, HCQ review, patient directory and licence in one card.
 * The actions and their rules are the C10a lifecycle card's and the C2b-3b review card's, unchanged.
 */
export function ClinicStatusStrip({
  workspaceId,
  data,
  bookingOpen,
  listing,
  publicUrl,
}: {
  workspaceId: string;
  data: ClinicProfileData;
  bookingOpen: boolean;
  /** null: no directory status yet (no listed or not-listed claim). */
  listing: ListingStatus | null;
  publicUrl: string | null;
}) {
  const t = useTranslations("portal.clinicProfile.strip");
  return (
    <StatusStrip label={t("label")}>
      <StatusCell title={t("bookings")}>
        <BookingsState
          workspaceId={workspaceId}
          lifecycle={data.lifecycle}
          bookingOpen={bookingOpen}
          listed={listing?.listed ?? false}
        />
      </StatusCell>
      <StatusCell title={t("review")}>
        <ReviewState workspaceId={workspaceId} review={data.review} />
      </StatusCell>
      <StatusCell title={t("directory")}>
        <DirectoryState listing={listing} publicUrl={publicUrl} />
      </StatusCell>
      <StatusCell title={t("licence")}>
        <LicenceState workspaceId={workspaceId} data={data} />
      </StatusCell>
    </StatusStrip>
  );
}

const line = "flex min-w-0 items-center gap-2 text-sm font-semibold";

function useActionError() {
  const tErr = useTranslations("portal.shop.errors");
  const { toast } = useFeedback();
  return (error: string) => {
    const key = tErr.has(error as never) ? error : "unavailable";
    toast({ variant: "error", title: tErr("title"), description: tErr(key as never) });
  };
}

/** C10a: pause or resume; HCQ pauses and closures with their reason. §7.1: the "listed" sentence follows the directory. */
function BookingsState({
  workspaceId,
  lifecycle,
  bookingOpen,
  listed,
}: {
  workspaceId: string;
  lifecycle: ClinicProfileData["lifecycle"];
  bookingOpen: boolean;
  listed: boolean;
}) {
  const t = useTranslations("portal.clinicLifecycle");
  const router = useRouter();
  const { toast } = useFeedback();
  const fail = useActionError();
  const [busy, setBusy] = useState(false);
  const paused = lifecycle.state === "paused";
  const run = async () => {
    setBusy(true);
    const result = await setClinicPaused({ workspaceId, paused: !paused }).catch(
      () => ({ ok: false, error: "unavailable" }) as const,
    );
    setBusy(false);
    // A repeated click finds the clinic already in the wanted state: treat it as done.
    if (!result.ok && result.error !== "invalid_transition") return fail(result.error);
    toast({ variant: "success", title: paused ? t("resumed") : t("pausedDone") });
    router.refresh();
  };
  if (lifecycle.state === "closed")
    return (
      <div className="grid gap-2">
        <p className={cn(line, "text-danger-ink")}>
          <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
          {t("stateClosed")}
        </p>
        <p role="status" className="text-sm text-ink">
          {t("closed", { reason: lifecycle.closeReason ?? "" })}
        </p>
      </div>
    );
  if (paused && lifecycle.pausedSide === "hcq")
    return (
      <div className="grid gap-2">
        <p className={cn(line, "text-warning")}>
          <PauseCircle aria-hidden="true" className="size-4 shrink-0" />
          {t("statePaused")}
        </p>
        <p role="status" className="text-sm text-ink">
          {t("pausedByHcq", { reason: lifecycle.pauseReason ?? "" })}
        </p>
      </div>
    );
  return (
    <div className="grid gap-2">
      <p className={cn(line, paused ? "text-warning" : "text-ink")}>
        {paused ? (
          <PauseCircle aria-hidden="true" className="size-4 shrink-0" />
        ) : (
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-brand-green" />
        )}
        {paused ? t("statePaused") : t("stateOpen")}
      </p>
      <p className="text-sm text-body">
        {paused
          ? t("pausedByClinic")
          : bookingOpen
            ? t("openText")
            : listed
              ? t("openTextClosed")
              : t("openTextNotListed")}
      </p>
      <div>
        <button
          type="button"
          className={paused ? buttonClass.primary : buttonClass.outline}
          disabled={busy}
          onClick={() => void run()}
        >
          {paused ? t("resume") : t("pause")}
        </button>
      </div>
    </div>
  );
}

const STEPS = ["description", "hours", "location", "licence"] as const;

/** C2b-3b: the review state, the four steps (open ones linked where they are done) and "Submit for HCQ review". */
function ReviewState({
  workspaceId,
  review,
}: {
  workspaceId: string;
  review: ClinicProfileData["review"];
}) {
  const t = useTranslations("portal.clinicReview");
  const tS = useTranslations("portal.clinicProfile.strip");
  const tStatus = useTranslations("portal.profileState.states");
  const router = useRouter();
  const { toast } = useFeedback();
  const fail = useActionError();
  const [busy, setBusy] = useState(false);
  const canSubmit = review.state === "draft" || review.state === "changes_requested";
  const submit = async () => {
    setBusy(true);
    const result = await submitClinicProfile({ workspaceId }).catch(
      () => ({ ok: false, error: "unavailable" }) as const,
    );
    setBusy(false);
    if (!result.ok) return fail(result.error);
    toast({ variant: "success", title: t("submitted") });
    router.refresh();
  };
  const tone =
    review.state === "approved"
      ? "text-ink"
      : review.state === "changes_requested"
        ? "text-warning"
        : review.state === "paused"
          ? "text-danger-ink"
          : "text-ink";
  const ready = STEPS.length - STEPS.filter((s) => review.missing.includes(s)).length;
  // Where each open step is done: hours on Schedule; description in the form; licence in this strip; the pin on the map card.
  const target: Record<(typeof STEPS)[number], string> = {
    description: "#clinic-about",
    hours: "schedule",
    location: "#clinic-map",
    licence: "#clinic-licence",
  };
  return (
    <div className="grid gap-2">
      <p className={cn(line, tone)}>
        {review.state === "approved" ? (
          <BadgeCheck aria-hidden="true" className="size-4 shrink-0 text-green-ink" />
        ) : review.state === "in_review" ? (
          <Clock aria-hidden="true" className="size-4 shrink-0 text-brand-blue" />
        ) : review.state === "draft" ? (
          <CircleDashed aria-hidden="true" className="size-4 shrink-0 text-body" />
        ) : (
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
        )}
        {tStatus(review.state)}
        {canSubmit && (
          <span className="font-normal text-body">· {tS("ready", { count: ready })}</span>
        )}
      </p>
      <p className="text-sm text-body">
        {review.state === "changes_requested"
          ? t("changes_requested", { reason: review.reason ?? "" })
          : t(review.state)}
      </p>
      {canSubmit && (
        <>
          <ul aria-label={t("stepsTitle")} className="grid gap-1">
            {STEPS.map((step) => {
              const done = !review.missing.includes(step);
              const label = t(`steps.${step}`);
              return (
                <li key={step} className="flex items-start gap-2 text-sm">
                  {done ? (
                    <CircleCheck
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-green-ink"
                    />
                  ) : (
                    <CircleDashed aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-body" />
                  )}
                  <span className="sr-only">{done ? t("done") : t("todo")}: </span>
                  {done ? (
                    <span className="text-body">{label}</span>
                  ) : step === "hours" ? (
                    <Link
                      href={workspaceHref(workspaceId, "clinic/schedule")}
                      className="font-medium text-brand-blue underline-offset-4 hover:underline"
                    >
                      {label}
                    </Link>
                  ) : (
                    <a
                      href={target[step]}
                      className="font-medium text-brand-blue underline-offset-4 hover:underline"
                    >
                      {label}
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
          <div>
            <button
              type="button"
              className={buttonClass.primary}
              disabled={busy || review.missing.length > 0}
              onClick={() => void submit()}
            >
              {t("submit")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** C1: listed or not, the server's reasons, and the public page only when listed. */
function DirectoryState({
  listing,
  publicUrl,
}: {
  listing: ListingStatus | null;
  publicUrl: string | null;
}) {
  const t = useTranslations("portal.clinicProfile.strip");
  const tDir = useTranslations("portal.directoryStatus");
  if (!listing)
    return (
      <p className={cn(line, "text-ink")}>
        <CircleMinus aria-hidden="true" className="size-4 shrink-0 text-body" />
        {tDir("pending")}
      </p>
    );
  const reasons = [...new Set(listing.reasons.map(reasonKey))];
  return (
    <div className="grid gap-2">
      <p className={cn(line, "text-ink")}>
        {listing.listed ? (
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-brand-green" />
        ) : (
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning" />
        )}
        {listing.listed ? t("listed") : t("notListed")}
      </p>
      {listing.listed ? (
        <p className="text-sm text-body">
          {tDir("listedClinic")} {listing.onMap ? tDir("onMap") : tDir("notOnMap")}
        </p>
      ) : (
        reasons.length > 0 && (
          <ul className="grid list-disc gap-1 pl-5 text-sm text-body">
            {reasons.map((r) => (
              <li key={r}>{tDir(`reasons.${r}`)}</li>
            ))}
          </ul>
        )
      )}
      {listing.listed && publicUrl && (
        <a
          href={publicUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg text-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
        >
          {t("openPublic")}
          <ExternalLink aria-hidden="true" className="size-4" />
          <span className="sr-only"> {t("opensNewTab")}</span>
        </a>
      )}
    </div>
  );
}

const LICENCE_TONE: Record<ClinicProfileData["licence"]["status"], string> = {
  valid: "text-ink",
  no_expiry: "text-ink",
  due_soon: "text-warning",
  expired: "text-danger-ink",
  unknown: "text-ink",
};

/** C2b-2: the licence facts with the database's status; the change request opens in a dialog. */
function LicenceState({ workspaceId, data }: { workspaceId: string; data: ClinicProfileData }) {
  const t = useTranslations("portal.clinicChanges");
  const format = useFormatter();
  const l = data.licence;
  const date = (d: string) => format.dateTime(new Date(d), { dateStyle: "medium" });
  return (
    <div id="clinic-licence" className="grid scroll-mt-24 gap-2">
      <p className={cn(line, LICENCE_TONE[l.status])}>
        {l.status === "valid" || l.status === "no_expiry" ? (
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-brand-green" />
        ) : l.status === "unknown" ? (
          <CircleDashed aria-hidden="true" className="size-4 shrink-0 text-body" />
        ) : (
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
        )}
        {t(`licenceStatus.${l.status}`)}
      </p>
      <dl className="grid gap-0.5 text-sm">
        <div className="flex flex-wrap gap-x-1.5">
          <dt className="text-body">{t("licenceNumber")}:</dt>
          <dd className="[overflow-wrap:anywhere] text-ink">{l.number ?? "—"}</dd>
        </div>
        <div className="flex flex-wrap gap-x-1.5">
          <dt className="text-body">{t("licenceAuthority")}:</dt>
          <dd className="[overflow-wrap:anywhere] text-ink">{l.authority ?? "—"}</dd>
        </div>
        <div className="flex flex-wrap gap-x-1.5">
          <dt className="text-body">{t("licenceExpiry")}:</dt>
          <dd className="text-ink">{l.expiresOn ? date(l.expiresOn) : t("noExpiry")}</dd>
        </div>
      </dl>
      <p className="flex items-center gap-1.5 text-xs text-body">
        {l.verifiedOn && <BadgeCheck aria-hidden="true" className="size-3.5 text-green-ink" />}
        {l.verifiedOn ? t("verifiedOn", { date: date(l.verifiedOn) }) : t("notVerified")}
      </p>
      <LicenceAction workspaceId={workspaceId} data={data} />
    </div>
  );
}
