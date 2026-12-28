"use client";

import { useRef, useState } from "react";
import { BadgeCheck, Check, Clock, FileSignature, Info, Lock, Pencil } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  useFeedback,
} from "@acurexpress/ui";
import { createClient } from "@acurexpress/db/client";
import { useRouter } from "@/i18n/navigation";
import { prepareFile } from "@/features/documents/prepare-file";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { RadioCards } from "@/features/portal-shell/ui/choice-cards";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { FileDrop } from "@/features/portal-shell/ui/file-picker";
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
 * C3b-2: the doctor's reviewed details; UI-R1 §7: one aligned table (Credential, Current value, Status, Action).
 * Each row shows the current value, "No change pending" or "Under review" (with what was asked for), the last
 * rejection reason, and "Request a change" (a dialog) or "Withdraw".
 * Below 768px each row stacks: label, value, status, then a full-width action.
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
  const tC = useTranslations("portal.doctorProfile.credentials");
  const format = useFormatter();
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
  const cellLabel = "text-xs font-medium text-body md:sr-only";
  const cell = "max-md:block md:px-4 md:py-3.5 md:align-middle";

  return (
    <section
      aria-labelledby={`${workspaceId}-credentials`}
      className="panel bg-panel p-4 md:p-5 xl:p-6"
    >
      <h2
        id={`${workspaceId}-credentials`}
        className="flex items-center gap-2 text-lg font-semibold text-ink"
      >
        <Lock aria-hidden="true" className="size-5 text-brand-blue" />
        {tP("credentialsTitle")}
      </h2>
      <p className="mt-1 text-sm text-body">{t("intro")}</p>
      <table className="mt-3 w-full border-collapse text-sm max-md:block md:mt-4">
        <thead className="max-md:sr-only">
          <tr className="border-b border-line text-left text-xs font-medium text-body">
            <th scope="col" className="px-4 py-2 font-medium">
              {tC("credential")}
            </th>
            <th scope="col" className="px-4 py-2 font-medium">
              {tC("current")}
            </th>
            <th scope="col" className="px-4 py-2 font-medium">
              {tC("status")}
            </th>
            <th scope="col" className="px-4 py-2 text-right font-medium">
              {tC("action")}
            </th>
          </tr>
        </thead>
        <tbody className="max-md:grid max-md:gap-3">
          {rows.map(({ kind, label }) => {
            const pending = pendingOf(kind);
            const rejected = lastRejected(kind);
            const open = editing === kind && !pending;
            return (
              <tr
                key={kind}
                className="border-line max-md:grid max-md:gap-2 max-md:rounded-xl max-md:border max-md:p-4 md:border-b md:last:border-b-0"
              >
                <th scope="row" className={`${cell} text-left font-semibold text-ink`}>
                  {label}
                </th>
                <td className={`${cell} text-ink`}>
                  <span className={cellLabel}>{tC("current")}: </span>
                  <span className="[overflow-wrap:anywhere]">{valueText(kind, current[kind])}</span>
                  {kind === "registration" && (
                    <span className="mt-0.5 flex items-center gap-1 text-xs text-body">
                      {data.registrationVerified && (
                        <BadgeCheck aria-hidden="true" className="size-3.5 text-green-ink" />
                      )}
                      {data.registrationVerified ? tC("certChecked") : tC("certNotChecked")}
                    </span>
                  )}
                </td>
                <td className={cell}>
                  <span className={cellLabel}>{tC("status")}: </span>
                  {pending ? (
                    <span className="grid gap-1">
                      <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-tint-amber px-2.5 py-0.5 text-xs font-semibold text-warning">
                        <Clock aria-hidden="true" className="size-3.5" />
                        {tC("underReview", {
                          date: pending.requestedAt
                            ? format.dateTime(new Date(pending.requestedAt), {
                                dateStyle: "medium",
                              })
                            : "—",
                        })}
                      </span>
                      <span className="text-xs [overflow-wrap:anywhere] text-body">
                        {tC("asked", { value: valueText(kind, pending.proposed) })}
                      </span>
                    </span>
                  ) : (
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-page px-2.5 py-0.5 text-xs font-medium text-ink">
                      <Check aria-hidden="true" className="size-3.5" />
                      {tC("noPending")}
                    </span>
                  )}
                  {rejected?.decisionReason && !pending && (
                    <span className="mt-1 block text-xs text-body">
                      {t("rejected", { reason: rejected.decisionReason })}
                    </span>
                  )}
                </td>
                <td className={`${cell} md:text-right`}>
                  {pending ? (
                    <WithdrawButton
                      label={label}
                      onWithdraw={async () =>
                        done(
                          await withdrawDoctorChange({ workspaceId, id: pending.id }),
                          t("withdrawn"),
                        )
                      }
                    />
                  ) : (
                    <RequestChangeDialog
                      workspaceId={workspaceId}
                      kind={kind}
                      label={label}
                      current={current[kind]}
                      currentText={valueText(kind, current[kind])}
                      open={open}
                      onOpenChange={(next) => setEditing(next ? kind : null)}
                      onDone={(r) => done(r, t("sent"))}
                    />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function WithdrawButton({
  label,
  onWithdraw,
}: {
  label: string;
  onWithdraw: () => Promise<boolean>;
}) {
  const t = useTranslations("portal.doctorChanges");
  return (
    <ConfirmDialog
      trigger={
        <button
          type="button"
          className="inline-flex min-h-11 items-center justify-center rounded-lg px-3 text-sm font-semibold text-danger-ink hover:bg-danger-bg focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none max-md:w-full max-md:border max-md:border-danger-line"
        >
          {t("withdraw")}
          <span className="sr-only">: {label}</span>
        </button>
      }
      title={t("withdrawTitle")}
      description={t("withdrawBody")}
      confirmLabel={t("withdraw")}
      onConfirm={() => onWithdraw()}
    />
  );
}

type Mode = "online" | "at_clinic" | "both";

/**
 * UI-R1 §8: "Request a change" opens a dialog (520px): the current value in a tinted panel, the new value with
 * the same limits, the proof as a drop area (PDF, JPEG or PNG up to 5 MB, the same upload flow), consultation
 * mode as radio cards (no proof, as before), and the D3 note on what an approval changes. Radix returns focus
 * to the row's button when the dialog closes; while sending, it stays open.
 */
function RequestChangeDialog({
  workspaceId,
  kind,
  label,
  current,
  currentText,
  open,
  onOpenChange,
  onDone,
}: {
  workspaceId: string;
  kind: DoctorChangeKind;
  label: string;
  current: Record<string, string | null>;
  currentText: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (r: ShopActionResult) => boolean;
}) {
  const t = useTranslations("portal.doctorChanges");
  const tP = useTranslations("portal.doctorProfile");
  const tUi = useTranslations("portal.ui");
  const message = useMessages();
  const fields = FIELDS[kind];
  const start = () =>
    Object.fromEntries(
      (kind === "consult_mode" ? [{ key: "consult_mode" }] : fields).map((f) => [
        f.key,
        current[f.key] ?? "",
      ]),
    );
  const [values, setValues] = useState<Record<string, string>>(start);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const needsProof = kind !== "consult_mode";
  const titleId = `${workspaceId}-${kind}-change`; // names the radio group

  const showErrors = (next: Record<string, string>) => {
    setErrors(next);
    // Focus the first field that needs fixing (its message is in its description).
    requestAnimationFrame(() =>
      formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(),
    );
  };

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
    if (Object.keys(next).length) return showErrors(next);
    setErrors({});
    setBusy(true);
    try {
      let fileId = "";
      if (needsProof && file) {
        const up = await uploadDoctorFile(workspaceId, "credential_proof", file);
        if (!up.ok) return showErrors({ proof: message(up.error) });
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
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        if (next) {
          // A fresh form each time it opens.
          setValues(start());
          setFile(null);
          setErrors({});
        }
        onOpenChange(next);
      }}
    >
      <DialogTrigger asChild>
        <button type="button" className={`${buttonClass.outline} max-md:w-full`}>
          <Pencil aria-hidden="true" className="size-4" />
          {t("request")}
          <span className="sr-only">: {label}</span>
        </button>
      </DialogTrigger>
      <DialogContent
        closeLabel={tUi("close")}
        className="max-w-[520px] gap-0 p-0"
        onOpenAutoFocus={(e) => {
          // Start on the chosen mode (a radio group's focus belongs on its checked option) or the first field.
          const start = formRef.current?.querySelector<HTMLElement>(
            "input[type=radio]:checked, input:not([type=radio])",
          );
          if (start) {
            e.preventDefault();
            start.focus();
          }
        }}
      >
        <form ref={formRef} noValidate onSubmit={submit} className="grid gap-4 p-4 sm:p-6">
          <div className="grid gap-1 pr-10">
            <DialogTitle>{t("dialogTitle", { credential: label })}</DialogTitle>
            <DialogDescription>{t("dialogIntro")}</DialogDescription>
          </div>
          <div className="rounded-xl border border-line bg-page px-4 py-3 text-sm">
            <p className="text-xs font-medium text-body">{t("currentValue")}</p>
            <p className="mt-0.5 font-semibold [overflow-wrap:anywhere] text-ink">{currentText}</p>
          </div>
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
            <div className="grid gap-2">
              <p aria-hidden="true" className="text-sm font-semibold text-ink">
                {t("newValue")}
              </p>
              <RadioCards<Mode>
                name={`${titleId}-mode`}
                legend={tP("consultMode")}
                value={(values.consult_mode ?? "") as Mode}
                onChange={(consult_mode) => setValues({ consult_mode })}
                options={(["online", "at_clinic", "both"] as const).map((m) => ({
                  value: m,
                  title: tP(`modes.${m}`),
                }))}
              />
              {errors.consult_mode && (
                <p className="text-sm font-medium text-error">{errors.consult_mode}</p>
              )}
            </div>
          )}
          {needsProof && (
            <Field
              label={t(`proof.${kind}` as never)}
              required
              hint={t("proofHint")}
              error={errors.proof ?? null}
            >
              {({ id, describedBy, invalid }) => (
                <FileDrop
                  id={id}
                  file={file}
                  onChange={(chosen) => {
                    setFile(chosen);
                    if (chosen)
                      setErrors((current) => {
                        const rest = { ...current };
                        delete rest.proof;
                        return rest;
                      });
                  }}
                  accept="application/pdf,image/jpeg,image/png"
                  describedBy={describedBy}
                  invalid={invalid}
                />
              )}
            </Field>
          )}
          {needsProof ? (
            <p className="flex gap-2 rounded-xl border border-warning-line bg-tint-amber px-4 py-3 text-sm text-warning-ink">
              <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {t("endsVerified")}
            </p>
          ) : (
            <p className="text-sm text-body">{t("reviewHint")}</p>
          )}
          <div className="flex flex-col-reverse gap-2 border-t border-line pt-3 sm:flex-row sm:justify-end md:pt-4">
            <DialogClose asChild>
              <button type="button" className={buttonClass.outline} disabled={busy}>
                {t("cancel")}
              </button>
            </DialogClose>
            <button
              type="submit"
              className={buttonClass.primary}
              disabled={busy}
              aria-busy={busy || undefined}
            >
              {busy ? t("sending") : t("send")}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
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
  // UI-R1: compact, for the status strip's Agreement cell (the cell names it; the upload logic is unchanged).
  return (
    <div className="grid gap-2 text-sm">
      <p className="flex items-start gap-2 font-semibold text-ink">
        <FileSignature aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-blue" />
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {t("agreementTitle")}
          {uploadedOn ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-tint-green px-2 py-0.5 text-xs font-semibold text-green-ink">
              <Check aria-hidden="true" className="size-3.5" />
              {t("onFile")}
            </span>
          ) : (
            <span className="rounded-full bg-page px-2 py-0.5 text-xs font-medium text-body">
              {t("notOnFile")}
            </span>
          )}
        </span>
      </p>
      <p className="text-xs text-body">
        {uploadedOn
          ? t("uploadedShort", {
              date: format.dateTime(new Date(uploadedOn), { dateStyle: "medium" }),
            })
          : t("agreementNone")}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <input
          ref={input}
          id={id}
          type="file"
          accept="application/pdf"
          className="peer sr-only"
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            if (chosen) void upload(chosen);
          }}
        />
        <label
          htmlFor={id}
          className="inline-flex min-h-11 cursor-pointer items-center rounded-lg font-semibold text-brand-blue underline-offset-4 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-blue hover:underline"
          aria-disabled={busy || undefined}
        >
          {busy ? t("uploading") : uploadedOn ? t("agreementReplace") : t("agreementUpload")}
        </label>
        <span className="text-xs text-body">{t("agreementHint")}</span>
      </div>
      {error && (
        <p role="alert" className="text-sm font-semibold text-error">
          {error}
        </p>
      )}
    </div>
  );
}
