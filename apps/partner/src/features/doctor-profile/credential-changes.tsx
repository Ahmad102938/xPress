"use client";

import { useRef, useState } from "react";
import { FileSignature, Lock } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import { createClient } from "@acurexpress/db/client";
import { useRouter } from "@/i18n/navigation";
import { prepareFile } from "@/features/documents/prepare-file";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import type { ShopActionResult } from "@/features/shop/result";
import {
  finalizeDoctorFile,
  requestDoctorChange,
  startDoctorFile,
  submitDoctorAgreement,
  withdrawDoctorChange,
} from "./change-actions";
import type { DoctorChangeKind, DoctorProfileData } from "./data";

type Purpose = "credential_proof" | "agreement";
const MAX = 5_242_880;

/** Uploads one file to the private bucket through a signed link; returns its id or an error key. */
async function uploadDoctorFile(
  workspaceId: string,
  purpose: Purpose,
  chosen: File,
): Promise<{ ok: true; fileId: string } | { ok: false; error: string }> {
  const allowed =
    purpose === "agreement"
      ? (["application/pdf"] as const)
      : (["application/pdf", "image/jpeg", "image/png"] as const);
  const prepared = await prepareFile(chosen, [...allowed], "evidence");
  if (!prepared.ok || prepared.size > MAX) return { ok: false, error: "fileInvalid" };
  const mime = prepared.mime as "application/pdf" | "image/jpeg" | "image/png";
  const started = await startDoctorFile({ workspaceId, purpose, mime, size: prepared.size });
  if (!started.ok) return { ok: false, error: started.error };
  const { error } = await createClient()
    .storage.from("partner-documents")
    .uploadToSignedUrl(started.path, started.token, prepared.file, {
      contentType: mime,
      upsert: false,
    });
  if (error) return { ok: false, error: "upload_missing" };
  const finished = await finalizeDoctorFile({ workspaceId, fileId: started.fileId, mime });
  if (!finished.ok) return { ok: false, error: finished.error };
  return { ok: true, fileId: started.fileId };
}

function useMessages() {
  const t = useTranslations("portal.doctorChanges");
  const tErr = useTranslations("portal.shop.errors");
  return (key: string) =>
    key === "fileInvalid"
      ? t("fileInvalid")
      : tErr.has(key as never)
        ? tErr(key as never)
        : tErr("unavailable");
}

const FIELDS: Record<DoctorChangeKind, { key: string; min: number; max: number }[]> = {
  name: [{ key: "full_name", min: 2, max: 80 }],
  registration: [
    { key: "registration_number", min: 3, max: 60 },
    { key: "state_council", min: 2, max: 120 },
  ],
  qualifications: [
    { key: "qualifications", min: 2, max: 200 },
    { key: "speciality", min: 2, max: 60 },
  ],
  consult_mode: [],
};

/**
 * C3b-2: the doctor's reviewed details. Each row shows the current value, a pending request (Withdraw) or the
 * last rejection reason, and "Request a change" (with a proof file for credentials).
 */
export function CredentialChanges({
  workspaceId,
  data,
}: {
  workspaceId: string;
  data: DoctorProfileData;
}) {
  const t = useTranslations("portal.doctorChanges");
  const tP = useTranslations("portal.doctorProfile");
  const router = useRouter();
  const { toast } = useFeedback();
  const message = useMessages();
  const [editing, setEditing] = useState<DoctorChangeKind | null>(null);

  const done = (result: ShopActionResult, success: string): boolean => {
    if (!result.ok) {
      toast({ variant: "error", title: t("errorTitle"), description: message(result.error) });
      return false;
    }
    toast({ variant: "success", title: success });
    setEditing(null);
    router.refresh();
    return true;
  };
  const pendingOf = (kind: DoctorChangeKind) =>
    data.changes.find((c) => c.kind === kind && c.status === "pending");
  const lastRejected = (kind: DoctorChangeKind) => {
    const last = data.changes.find((c) => c.kind === kind && c.status !== "pending");
    return last?.status === "rejected" ? last : null;
  };
  const modeLabel = (m: string | null | undefined) =>
    m === "online" || m === "at_clinic" || m === "both" ? tP(`modes.${m}`) : "—";
  const valueText = (kind: DoctorChangeKind, v: Record<string, string | null | undefined>) =>
    kind === "consult_mode"
      ? modeLabel(v.consult_mode)
      : FIELDS[kind]
          .map((f) => v[f.key])
          .filter(Boolean)
          .join(" · ") || "—";

  const current: Record<DoctorChangeKind, Record<string, string | null>> = {
    name: { full_name: data.fullName },
    registration: {
      registration_number: data.registrationNumber,
      state_council: data.stateCouncil,
    },
    qualifications: { qualifications: data.qualifications, speciality: data.speciality },
    consult_mode: { consult_mode: data.consultMode },
  };
  const rows: { kind: DoctorChangeKind; label: string }[] = [
    { kind: "name", label: tP("fullName") },
    { kind: "registration", label: tP("registration") },
    { kind: "qualifications", label: t("qualificationsRow") },
    { kind: "consult_mode", label: tP("consultMode") },
  ];

  return (
    <Card title={tP("credentialsTitle")} icon={Lock} description={t("intro")}>
      <div className="grid gap-4 px-4 pb-5 sm:px-5">
        {rows.map(({ kind, label }) => {
          const pending = pendingOf(kind);
          const rejected = lastRejected(kind);
          return (
            <div
              key={kind}
              className="grid gap-2 border-b border-line pb-4 last:border-b-0 last:pb-0"
            >
              <p className="text-sm font-semibold text-ink">{label}</p>
              <p className="[overflow-wrap:anywhere] text-ink">{valueText(kind, current[kind])}</p>
              {pending ? (
                <PendingLine
                  text={t("pendingValue", { value: valueText(kind, pending.proposed) })}
                  onWithdraw={async () =>
                    done(
                      await withdrawDoctorChange({ workspaceId, id: pending.id }),
                      t("withdrawn"),
                    )
                  }
                />
              ) : editing === kind ? (
                <ChangeForm
                  workspaceId={workspaceId}
                  kind={kind}
                  initial={current[kind]}
                  onCancel={() => setEditing(null)}
                  onDone={(r) => done(r, t("sent"))}
                />
              ) : (
                <button
                  type="button"
                  className={buttonClass.outline}
                  onClick={() => setEditing(kind)}
                >
                  {t("request")}
                  <span className="sr-only">: {label}</span>
                </button>
              )}
              {rejected?.decisionReason && !pending && (
                <p className="text-sm text-body">
                  {t("rejected", { reason: rejected.decisionReason })}
                </p>
              )}
            </div>
          );
        })}
        <p className="text-xs text-body">
          {tP("reference")}: {data.reference}
        </p>
      </div>
    </Card>
  );
}

function PendingLine({ text, onWithdraw }: { text: string; onWithdraw: () => Promise<boolean> }) {
  const t = useTranslations("portal.doctorChanges");
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-tint-blue-soft p-3 text-sm ring-1 ring-line">
      <p className="min-w-0 flex-1 [overflow-wrap:anywhere] text-ink">{text}</p>
      <ConfirmDialog
        trigger={
          <button type="button" className={buttonClass.outline}>
            {t("withdraw")}
          </button>
        }
        title={t("withdrawTitle")}
        description={t("withdrawBody")}
        confirmLabel={t("withdraw")}
        onConfirm={() => onWithdraw()}
      />
    </div>
  );
}

function ChangeForm({
  workspaceId,
  kind,
  initial,
  onCancel,
  onDone,
}: {
  workspaceId: string;
  kind: DoctorChangeKind;
  initial: Record<string, string | null>;
  onCancel: () => void;
  onDone: (r: ShopActionResult) => boolean;
}) {
  const t = useTranslations("portal.doctorChanges");
  const tP = useTranslations("portal.doctorProfile");
  const message = useMessages();
  const fields = FIELDS[kind];
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (kind === "consult_mode" ? [{ key: "consult_mode" }] : fields).map((f) => [
        f.key,
        initial[f.key] ?? "",
      ]),
    ),
  );
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const needsProof = kind !== "consult_mode";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    for (const f of fields) {
      const v = (values[f.key] ?? "").trim();
      if (v.length < f.min || v.length > f.max)
        next[f.key] = t("fieldInvalid", { min: f.min, max: f.max });
    }
    if (kind === "consult_mode" && !values.consult_mode) next.consult_mode = t("modeRequired");
    if (needsProof && !file) next.proof = t("proofRequired");
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      let fileId = "";
      if (needsProof && file) {
        const up = await uploadDoctorFile(workspaceId, "credential_proof", file);
        if (!up.ok) return setErrors({ proof: message(up.error) });
        fileId = up.fileId;
      }
      const v = (k: string) => (values[k] ?? "").trim();
      const input =
        kind === "name"
          ? { workspaceId, kind, fileId, fullName: v("full_name") }
          : kind === "registration"
            ? {
                workspaceId,
                kind,
                fileId,
                registrationNumber: v("registration_number"),
                stateCouncil: v("state_council"),
              }
            : kind === "qualifications"
              ? {
                  workspaceId,
                  kind,
                  fileId,
                  qualifications: v("qualifications"),
                  speciality: v("speciality"),
                }
              : { workspaceId, kind, consultMode: v("consult_mode") };
      onDone(await requestDoctorChange(input));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form noValidate onSubmit={submit} className="grid gap-3">
      {fields.map((f) => (
        <Field
          key={f.key}
          label={t(`fields.${f.key}` as never)}
          required
          error={errors[f.key] ?? null}
        >
          {({ id, describedBy, invalid }) => (
            <input
              id={id}
              className={inputClass}
              value={values[f.key] ?? ""}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              aria-required="true"
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
            />
          )}
        </Field>
      ))}
      {kind === "consult_mode" && (
        <Field label={tP("consultMode")} required error={errors.consult_mode ?? null}>
          {({ id, describedBy, invalid }) => (
            <select
              id={id}
              className={inputClass}
              value={values.consult_mode ?? ""}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(e) => setValues({ consult_mode: e.target.value })}
            >
              <option value="">—</option>
              {(["online", "at_clinic", "both"] as const).map((m) => (
                <option key={m} value={m}>
                  {tP(`modes.${m}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      {needsProof && (
        <Field
          label={t(`proof.${kind}` as never)}
          required
          hint={t("proofHint")}
          error={errors.proof ?? null}
        >
          {({ id, describedBy, invalid }) => (
            <input
              id={id}
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              className="block w-full text-sm text-ink file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-line file:bg-panel file:px-3 file:font-semibold"
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              aria-required="true"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          )}
        </Field>
      )}
      <p className="text-xs text-body">{needsProof ? t("endsVerified") : t("reviewHint")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.primary} disabled={busy}>
          {busy ? t("sending") : t("send")}
        </button>
        <button type="button" className={buttonClass.outline} onClick={onCancel}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}

/** C3b-2: the signed A-CureXpress agreement (PDF) the doctor uploads for HCQ to confirm. */
export function AgreementUpload({
  workspaceId,
  uploadedOn,
}: {
  workspaceId: string;
  uploadedOn: string | null;
}) {
  const t = useTranslations("portal.doctorChanges");
  const format = useFormatter();
  const router = useRouter();
  const message = useMessages();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const upload = async (chosen: File) => {
    setBusy(true);
    setError(null);
    try {
      const up = await uploadDoctorFile(workspaceId, "agreement", chosen);
      if (!up.ok) return setError(message(up.error));
      const result = await submitDoctorAgreement({ workspaceId, fileId: up.fileId });
      if (!result.ok) return setError(message(result.error));
      router.refresh();
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  const id = `${workspaceId}-agreement`;
  return (
    <div className="grid gap-2 border-t border-line pt-3">
      <p className="flex items-center gap-1.5 font-semibold text-ink">
        <FileSignature aria-hidden="true" className="size-4" />
        {t("agreementTitle")}
      </p>
      <p className="text-body">
        {uploadedOn
          ? t("agreementOn", {
              date: format.dateTime(new Date(uploadedOn), { dateStyle: "medium" }),
            })
          : t("agreementNone")}
      </p>
      <div>
        <input
          ref={input}
          id={id}
          type="file"
          accept="application/pdf"
          className="sr-only"
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            if (chosen) void upload(chosen);
          }}
        />
        <label
          htmlFor={id}
          className={`${buttonClass.outline} cursor-pointer has-[:focus-visible]:ring-2`}
          aria-disabled={busy || undefined}
        >
          {busy ? t("uploading") : uploadedOn ? t("agreementReplace") : t("agreementUpload")}
        </label>
        <p className="mt-1 text-xs text-body">{t("agreementHint")}</p>
      </div>
      {error && (
        <p role="alert" className="text-sm font-semibold text-error">
          {error}
        </p>
      )}
    </div>
  );
}
