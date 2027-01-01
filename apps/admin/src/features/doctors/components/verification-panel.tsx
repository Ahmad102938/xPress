"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleDashed, ShieldCheck, ShieldOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { card, field, fieldLabel } from "@/lib/ui";
import { revokeDoctorVerification, setDoctorBooking, verifyDoctor } from "../actions";
import type { DoctorDetail } from "../data";
import { OpenDoctorFile } from "./doctor-changes";

const CHECKS = ["registration_certificate", "qualification_certificate", "identity"] as const;

/** C3b-1: verification state, checks, Verify (agreement version + date), Revoke (reason), bookings switch. C3b-2: the uploaded agreement (opened before Verify). */
export function VerificationPanel({
  doctor,
  reasonMinChars,
}: {
  doctor: DoctorDetail;
  reasonMinChars: number;
}) {
  const t = useTranslations("doctors.verification");
  const tErr = useTranslations("doctors.errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const [version, setVersion] = useState("");
  const [signedOn, setSignedOn] = useState("");
  const v = doctor.verification;
  const fail = (key: string, result: { error: string; detail?: string }) =>
    setError({
      key,
      message: (tErr as unknown as (k: string, v: Record<string, string>) => string)(result.error, {
        detail: result.detail ?? "",
      }),
    });
  const run = (
    key: string,
    action: () => Promise<{ ok: boolean; error?: string; detail?: string }>,
    close: () => void,
  ) =>
    start(async () => {
      const result = await action();
      if (!result.ok)
        return fail(key, { error: result.error ?? "unavailable", detail: result.detail });
      setError(null);
      close();
      router.refresh();
    });
  const errorFor = (key: string) => (error?.key === key ? error.message : null);
  return (
    <section aria-labelledby="verification-title" className={`${card} p-4 sm:p-5`}>
      <h2 id="verification-title" className="flex items-center gap-2 text-lg font-bold text-ink">
        {v.state === "verified" ? (
          <ShieldCheck aria-hidden="true" className="size-5 text-brand-blue" />
        ) : (
          <ShieldOff aria-hidden="true" className="size-5 text-body" />
        )}
        {t("title")}
      </h2>
      <p className="mt-2 font-semibold text-ink">{t(`states.${v.state}`)}</p>
      {v.validUntil && v.state === "verified" && (
        <p className="text-sm text-body">{t("validUntil", { date: v.validUntil })}</p>
      )}
      {v.agreementVersion && v.verifiedOn && (
        <p className="text-sm text-body">
          {t("agreement", { version: v.agreementVersion, date: v.verifiedOn })}
        </p>
      )}
      {v.state === "revoked" && v.revokeReason && (
        <p className="text-sm text-ink">{t("revokeReason", { reason: v.revokeReason })}</p>
      )}

      <h3 className="mt-3 text-sm font-bold text-ink md:mt-4">{t("checksTitle")}</h3>
      <ul className="mt-1 grid gap-1 text-sm">
        {CHECKS.map((c) => {
          const missing = doctor.missingChecks.includes(c);
          return (
            <li key={c} className="flex items-start gap-2">
              {missing ? (
                <CircleDashed aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-body" />
              ) : (
                <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-green-ink" />
              )}
              <span className={missing ? "text-ink" : "text-body"}>
                {t(`checks.${c}`)}: {missing ? t("missing") : t("done")}
              </span>
            </li>
          );
        })}
      </ul>

      <h3 className="mt-3 text-sm font-bold text-ink md:mt-4">{t("agreementTitle")}</h3>
      {doctor.agreement ? (
        <div className="mt-1 grid gap-2 text-sm">
          <p className="text-ink">
            {doctor.agreement.intact
              ? t("agreementOn", { date: doctor.agreement.uploadedOn ?? "" })
              : t("agreementBroken")}
          </p>
          {doctor.agreement.intact && (
            <OpenDoctorFile fileId={doctor.agreement.fileId} label={t("openAgreement")} />
          )}
          <p className="text-xs text-body">{t("agreementHint")}</p>
        </div>
      ) : (
        <p className="mt-1 text-sm text-ink">{t("agreementNone")}</p>
      )}

      {doctor.canDecide && v.state !== "verified" && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2 md:mt-4 lg:grid-cols-1">
          <label className={fieldLabel}>
            {t("version")}
            <input
              className={field}
              value={version}
              maxLength={40}
              onChange={(e) => setVersion(e.target.value)}
            />
          </label>
          <label className={fieldLabel}>
            {t("signedOn")}
            <input
              className={field}
              type="date"
              value={signedOn}
              onChange={(e) => setSignedOn(e.target.value)}
            />
          </label>
          <div className="sm:col-span-2 lg:col-span-1">
            <ConfirmDialog
              trigger={
                <Button
                  type="button"
                  className="min-h-11 gap-2"
                  disabled={!version.trim() || !signedOn}
                >
                  <ShieldCheck aria-hidden="true" className="size-4" />
                  {t("verify")}
                </Button>
              }
              title={t("verifyTitle")}
              body={t("verifyBody")}
              confirmLabel={t("verify")}
              pending={pending}
              error={errorFor("verify")}
              onConfirm={(_r, close) =>
                run("verify", () => verifyDoctor({ doctorId: doctor.id, version, signedOn }), close)
              }
            />
          </div>
        </div>
      )}
      {doctor.canDecide && v.state === "verified" && (
        <div className="mt-3 md:mt-4">
          <ConfirmDialog
            trigger={
              <Button type="button" variant="outline" className="min-h-11 gap-2">
                <ShieldOff aria-hidden="true" className="size-4" />
                {t("revoke")}
              </Button>
            }
            title={t("revokeTitle")}
            body={t("revokeBody")}
            confirmLabel={t("revoke")}
            reasonMinChars={reasonMinChars}
            pending={pending}
            error={errorFor("revoke")}
            onConfirm={(reason, close) =>
              run("revoke", () => revokeDoctorVerification({ doctorId: doctor.id, reason }), close)
            }
          />
        </div>
      )}

      <h3 className="mt-3.5 text-sm font-bold text-ink md:mt-5">{t("bookingTitle")}</h3>
      <p className="text-sm text-ink">{doctor.bookingEnabled ? t("bookingOn") : t("bookingOff")}</p>
      <p className="text-xs text-body">{t("bookingHint")}</p>
      {doctor.canDecide && (
        <div className="mt-2">
          <ConfirmDialog
            trigger={
              <Button type="button" variant="outline" className="min-h-11">
                {doctor.bookingEnabled ? t("turnOff") : t("turnOn")}
              </Button>
            }
            title={t("toggleTitle")}
            body={t("toggleBody")}
            confirmLabel={doctor.bookingEnabled ? t("turnOff") : t("turnOn")}
            pending={pending}
            error={errorFor("booking")}
            onConfirm={(_r, close) =>
              run(
                "booking",
                () => setDoctorBooking({ doctorId: doctor.id, enabled: !doctor.bookingEnabled }),
                close,
              )
            }
          />
        </div>
      )}
    </section>
  );
}
