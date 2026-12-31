"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleSlash, FileText } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { formatDateTime } from "@/lib/age";
import { card } from "@/lib/ui";
import { decideDoctorChange, openDoctorFile } from "../actions";
import type { DoctorChange } from "../data";
import { DoctorEntries } from "./doctor-entries";

const KEYS: Record<DoctorChange["kind"], string[]> = {
  name: ["full_name"],
  registration: ["registration_number", "state_council", "registration_year"],
  qualifications: ["qualifications", "speciality"],
  education: [],
  photo: [],
  consult_mode: ["consult_mode"],
};

/**
 * C3b-2: a doctor's change requests: proposed next to current, Open proof (audited; required before
 * approving a credential), Approve, or Reject with a reason.
 */
export function DoctorChanges({
  doctorId,
  changes,
  qualifications,
  canDecide,
  reasonMinChars,
}: {
  doctorId: string;
  changes: DoctorChange[];
  /** DP1: the approved line, to compare an education list with. */
  qualifications: string | null;
  canDecide: boolean;
  reasonMinChars: number;
}) {
  const t = useTranslations("doctors.changes");
  const tList = useTranslations("doctors.list");
  const tErr = useTranslations("doctors.errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const valueText = (kind: DoctorChange["kind"], v: Record<string, string>) =>
    kind === "consult_mode"
      ? v.consult_mode
        ? tList(`modes.${v.consult_mode}` as never)
        : "—"
      : KEYS[kind]
          .map((k) => v[k])
          .filter(Boolean)
          .join(" · ") || "—";
  const decide = (
    c: DoctorChange,
    decision: "approve" | "reject",
    reason: string,
    close: () => void,
  ) =>
    start(async () => {
      const result = await decideDoctorChange({ doctorId, requestId: c.id, decision, reason });
      if (!result.ok) {
        setError({ key: `${c.id}:${decision}`, message: tErr(result.error) });
        return;
      }
      setError(null);
      close();
      router.refresh();
    });
  const errorFor = (key: string) => (error?.key === key ? error.message : null);

  return (
    <section aria-labelledby="doctor-changes-title" className={`${card} p-4 sm:p-5`}>
      <h2 id="doctor-changes-title" className="text-lg font-bold text-ink">
        {t("title")}
      </h2>
      {changes.length === 0 ? (
        <p className="mt-2 text-sm text-body">{t("none")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {changes.map((c) => {
            const kind = t(`kinds.${c.kind}`);
            return (
              <li key={c.id} className="grid gap-2 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-ink">{kind}</p>
                  <span className="rounded-full bg-tint-blue-soft px-2 py-0.5 text-xs font-semibold text-deep-blue">
                    {t(`status.${c.status}`)}
                  </span>
                </div>
                <dl className="grid gap-1 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-body">{t("current")}</dt>
                    <dd className="[overflow-wrap:anywhere] text-ink">
                      {c.kind === "education" ? (
                        <DoctorEntries entries={c.currentEntries} />
                      ) : c.kind === "photo" ? (
                        c.current.photo_file_id ? (
                          t("photoOnFile")
                        ) : (
                          t("photoNone")
                        )
                      ) : (
                        valueText(c.kind, c.current)
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-body">{t("proposed")}</dt>
                    <dd className="font-semibold [overflow-wrap:anywhere] text-ink">
                      {c.kind === "education" ? (
                        <DoctorEntries entries={c.proposedEntries} />
                      ) : c.kind === "photo" ? (
                        t("photoNew")
                      ) : (
                        valueText(c.kind, c.proposed)
                      )}
                    </dd>
                  </div>
                </dl>
                {c.kind === "education" && c.status === "pending" && (
                  <p className="rounded-lg border border-line bg-tint-blue-soft p-3 text-sm text-ink">
                    {t("educationCheck", { qualifications: qualifications ?? "—" })}
                  </p>
                )}
                <p className="text-xs text-body">
                  {t("requested", {
                    who: c.requestedBy ?? t("someone"),
                    at: formatDateTime(c.requestedAt),
                  })}
                  {c.decidedAt &&
                    ` · ${t("decided", { who: c.decidedBy ?? t("someone"), at: formatDateTime(c.decidedAt) })}`}
                </p>
                {c.fileId && (c.kind !== "photo" || c.status === "pending") && (
                  <OpenDoctorFile
                    fileId={c.fileId}
                    label={c.kind === "photo" ? t("openPhoto") : t("openProof")}
                    photo={c.kind === "photo"}
                  />
                )}
                {c.decisionReason && (
                  <p className="text-sm text-ink">{t("reason", { reason: c.decisionReason })}</p>
                )}
                {c.status === "pending" && canDecide && (
                  <div className="flex flex-wrap gap-2">
                    <ConfirmDialog
                      trigger={
                        <Button
                          aria-label={`${t("approve")}: ${kind}`}
                          type="button"
                          className="min-h-11 gap-2"
                        >
                          <CircleCheck aria-hidden="true" className="size-4" />
                          {t("approve")}
                        </Button>
                      }
                      title={t("approveTitle")}
                      body={t(
                        c.kind === "consult_mode"
                          ? "approveModeBody"
                          : c.kind === "photo"
                            ? "approvePhotoBody"
                            : c.endsVerification
                              ? "approveBody"
                              : "approveKeepsBody",
                      )}
                      confirmLabel={t("approve")}
                      pending={pending}
                      error={errorFor(`${c.id}:approve`)}
                      onConfirm={(_r, close) => decide(c, "approve", "", close)}
                    />
                    <ConfirmDialog
                      trigger={
                        <Button
                          aria-label={`${t("reject")}: ${kind}`}
                          type="button"
                          variant="outline"
                          className="min-h-11 gap-2"
                        >
                          <CircleSlash aria-hidden="true" className="size-4" />
                          {t("reject")}
                        </Button>
                      }
                      title={t("rejectTitle")}
                      body={t("rejectBody")}
                      confirmLabel={t("reject")}
                      reasonMinChars={reasonMinChars}
                      pending={pending}
                      error={errorFor(`${c.id}:reject`)}
                      onConfirm={(reason, close) => decide(c, "reject", reason, close)}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** C3b-2: opens a doctor's file (audited) in a new tab through a 60-second link. */
export function OpenDoctorFile({
  fileId,
  label,
  photo = false,
}: {
  fileId: string;
  label: string;
  photo?: boolean;
}) {
  const tErr = useTranslations("doctors.errors");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="outline"
        className="min-h-11 gap-2"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await openDoctorFile({ fileId, photo });
            if (!result.ok) return setError(tErr(result.error));
            setError(null);
            window.open(result.url, "_blank", "noopener,noreferrer");
          })
        }
      >
        <FileText aria-hidden="true" className="size-4" />
        {label}
      </Button>
      {error && (
        <p role="alert" className="text-sm font-semibold text-error">
          {error}
        </p>
      )}
    </div>
  );
}
