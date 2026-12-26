"use client";
import { useRouter } from "@/i18n/navigation";

import { useId, useRef, useState } from "react";
import { CircleCheck, FileUp, Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { INDIAN_STATE_CODES, type DocumentMime } from "@acurexpress/core";
import { cn, useFeedback } from "@acurexpress/ui";
import { OtpStep } from "@acurexpress/ui/auth";
import { createClient } from "@acurexpress/db/client";
import type { ShopChangeKind, ShopProfileReal } from "@/portal/data";
import { sendSubmitReverifyCode, verifySubmitReverifyCode } from "@/features/auth/actions";
import { prepareFile } from "@/features/documents/prepare-file";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { SidePanel } from "@/features/portal-shell/ui/side-panel";
import { requestShopChange } from "./actions";
import { finalizeShopFile, startShopFile } from "./file-actions";

/**
 * Change request panel (docs/specs/shop-partner-p1.md §14.4, U5): the fields of one reviewed item,
 * pre-filled with the current values, a reason and the file the kind needs. Uploads reuse the T4 flow
 * (prepare, start, signed upload, finalise with the type check). Submit sends the whole `proposed` object
 * to request_shop_change; the database validates every value. A request that needs a recent sign-in
 * shows the in-page email re-verify, then can be sent again.
 */
type Values = Record<string, string>;

const FIELDS: Record<ShopChangeKind, string[]> = {
  display_name: ["display_name"],
  primary_phone: ["primary_phone"],
  logo: [],
  address: ["address_line1", "address_line2", "landmark", "city", "state_code", "pincode"],
  drug_licence: ["number", "issuing_authority", "issued_on", "expires_on"],
  shop_registration: ["number", "issuing_authority", "issued_on", "expires_on"],
};
const REQUIRED: Record<ShopChangeKind, string[]> = {
  display_name: ["display_name"],
  primary_phone: ["primary_phone"],
  logo: [],
  address: ["address_line1", "city", "state_code", "pincode"],
  drug_licence: ["number", "issuing_authority", "expires_on"],
  shop_registration: [],
};
const FILE: Record<
  ShopChangeKind,
  { purpose: "logo" | "licence" | "address_proof"; required: boolean } | null
> = {
  display_name: null,
  primary_phone: null,
  logo: { purpose: "logo", required: true },
  address: { purpose: "address_proof", required: false },
  drug_licence: { purpose: "licence", required: true },
  shop_registration: { purpose: "licence", required: true },
};
const IMAGE: DocumentMime[] = ["image/jpeg", "image/png"];
const DOCS: DocumentMime[] = ["application/pdf", "image/jpeg", "image/png"];

/** The fields a kind proposes, from the current values (exported for tests). */
export function initialValues(
  kind: ShopChangeKind,
  current: { name: string; primaryPhone: string; real: ShopProfileReal },
): Values {
  if (kind === "display_name") return { display_name: current.name };
  if (kind === "primary_phone") return { primary_phone: current.primaryPhone };
  if (kind === "address") {
    const a = current.real.address;
    return {
      address_line1: a.address_line1,
      address_line2: a.address_line2 ?? "",
      landmark: a.landmark ?? "",
      city: a.city,
      state_code: a.state_code,
      pincode: a.pincode,
    };
  }
  if (kind === "logo") return {};
  const l = current.real.licences.find((x) => x.kind === kind);
  return {
    number: l?.number ?? "",
    issuing_authority: l?.issuingAuthority ?? "",
    issued_on: l?.issuedOn ?? "",
    expires_on: l?.expiresOn ?? "",
  };
}

/** Phones in the database's +91 form (10 digits, or 91 + 10 digits); anything else is sent as typed. */
export function normalisePhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  return value.trim();
}

/** The `proposed` object for a kind: exactly its keys, empty optional values as null. */
export function proposedFor(kind: ShopChangeKind, values: Values): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const key of FIELDS[kind]) {
    const value = (values[key] ?? "").trim();
    out[key] = key === "primary_phone" ? normalisePhone(value) : value === "" ? null : value;
  }
  if (kind === "display_name" || kind === "address") {
    for (const key of REQUIRED[kind]) out[key] = out[key] ?? "";
  }
  return out;
}

export function ChangeRequestPanel({
  open,
  onOpenChange,
  shopId,
  kind,
  current,
  maskedEmail,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shopId: string;
  kind: ShopChangeKind;
  current: { name: string; primaryPhone: string; real: ShopProfileReal };
  maskedEmail: string | null;
}) {
  const t = useTranslations("portal.shop.changes");
  const tErr = useTranslations("portal.shop.errors");
  const tStates = useTranslations("states");
  const tReverify = useTranslations("auth.reverify");
  const router = useRouter();
  const { toast } = useFeedback();
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState<Values>(() => initialValues(kind, current));
  const [reason, setReason] = useState("");
  const [fileId, setFileId] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"upload" | "send" | null>(null);
  const [reauth, setReauth] = useState<"needed" | "sent" | null>(null);
  const file = FILE[kind];
  const field = t(`kinds.${kind}`);

  const reset = () => {
    setValues(initialValues(kind, current));
    setReason("");
    setFileId(null);
    setFileName(null);
    setErrors({});
    setFormError(null);
    setReauth(null);
  };

  const upload = async (chosen: File) => {
    if (!file) return;
    setBusy("upload");
    setFormError(null);
    try {
      const prepared = await prepareFile(
        chosen,
        file.purpose === "logo" ? IMAGE : DOCS,
        // Logos are display images (compressed); every other shop file is evidence HCQ reads (kept original).
        file.purpose === "logo" ? "display" : "evidence",
      );
      if (!prepared.ok) return setFormError(tErr("invalid_file"));
      const started = await startShopFile({
        shopId,
        purpose: file.purpose,
        mime: prepared.mime,
        size: prepared.size,
      });
      if (!started.ok) return setFormError(message(started.error));
      const { error } = await createClient()
        .storage.from("partner-documents")
        .uploadToSignedUrl(started.path, started.token, prepared.file, {
          contentType: prepared.mime,
          upsert: false,
        });
      if (error) return setFormError(tErr("upload_missing"));
      const finished = await finalizeShopFile({ fileId: started.fileId, mime: prepared.mime });
      if (!finished.ok) return setFormError(message(finished.error));
      setFileId(started.fileId);
      setFileName(chosen.name);
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const message = (key: string) =>
    tErr.has(key as never) ? tErr(key as never) : tErr("unavailable");

  const send = async () => {
    const found: Record<string, string> = {};
    for (const key of REQUIRED[kind])
      if (!(values[key] ?? "").trim()) found[key] = tErr("invalid_field");
    if (!reason.trim()) found.reason = t("reasonRequired");
    if (file?.required && !fileId) found.file = t("fileRequired");
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) return;
    setBusy("send");
    try {
      const result = await requestShopChange({
        shopId,
        kind,
        proposed: proposedFor(kind, values),
        reason: reason.trim(),
        fileId,
      });
      if (result.ok) {
        toast({ variant: "success", title: t("sent") });
        onOpenChange(false);
        reset();
        router.refresh();
        return;
      }
      if (result.error === "reauth_required") return setReauth("needed");
      if (result.error === "invalid_field" && result.field) {
        setErrors({ [result.field]: tErr("invalid_field") });
        return;
      }
      if (result.error === "file_required") return setErrors({ file: t("fileRequired") });
      if (result.error === "reason_required") return setErrors({ reason: t("reasonRequired") });
      setFormError(message(result.error));
    } finally {
      setBusy(null);
    }
  };

  const input = (key: string, type: "text" | "tel" | "date" = "text") => (
    <Field
      key={key}
      label={t(`fields.${key}` as never)}
      required={REQUIRED[kind].includes(key)}
      error={errors[key] ?? null}
    >
      {({ id: inputId, describedBy, invalid }) =>
        key === "state_code" ? (
          <select
            id={inputId}
            className={inputClass}
            value={values[key] ?? ""}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            onChange={(e) => setValues({ ...values, [key]: e.target.value })}
          >
            <option value="" />
            {INDIAN_STATE_CODES.map((code) => (
              <option key={code} value={code}>
                {tStates.has(code as never) ? tStates(code as never) : code}
              </option>
            ))}
          </select>
        ) : (
          <input
            id={inputId}
            type={type}
            inputMode={type === "tel" ? "tel" : undefined}
            className={inputClass}
            value={values[key] ?? ""}
            maxLength={key === "display_name" ? 120 : key === "issuing_authority" ? 120 : 200}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            onChange={(e) => setValues({ ...values, [key]: e.target.value })}
          />
        )
      }
    </Field>
  );

  return (
    <SidePanel
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
      title={t("panelTitle", { field })}
      description={t("panelBody")}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            className={buttonClass.outline}
            onClick={() => {
              onOpenChange(false);
              reset();
            }}
          >
            {t("cancel")}
          </button>
          <button
            type="button"
            className={buttonClass.primary}
            disabled={busy !== null}
            aria-busy={busy === "send" || undefined}
            onClick={() => void send()}
          >
            <Send aria-hidden="true" className="size-4" />
            {busy === "send" ? t("sending") : t("send")}
          </button>
        </div>
      }
    >
      <div className="grid gap-4">
        {FIELDS[kind].map((key) =>
          input(
            key,
            key === "primary_phone"
              ? "tel"
              : key === "issued_on" || key === "expires_on"
                ? "date"
                : "text",
          ),
        )}

        {file && (
          <div>
            <p id={`${id}-file`} className="mb-1.5 text-[13px] font-semibold text-ink">
              {file.required ? t("file") : t("fileOptional")}
              {file.required && (
                <span aria-hidden="true" className="ml-0.5 text-error">
                  *
                </span>
              )}
            </p>
            <div
              className={cn(
                "flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-4 text-center",
                errors.file ? "border-error" : "border-line bg-tint-blue-soft",
              )}
            >
              {fileId ? (
                <p className="inline-flex items-center gap-2 font-semibold text-green-ink">
                  <CircleCheck aria-hidden="true" className="size-4" />
                  {t("fileReady")}
                  {fileName && (
                    <span className="font-normal break-all text-body">· {fileName}</span>
                  )}
                </p>
              ) : (
                <FileUp aria-hidden="true" className="size-7 text-brand-blue" />
              )}
              <p className="text-sm text-body">
                {file.purpose === "logo" ? t("fileHintImage") : t("fileHintDoc")}
              </p>
              <label className={cn(buttonClass.secondary, "cursor-pointer")}>
                {busy === "upload" ? t("uploading") : t("file")}
                <input
                  ref={fileInput}
                  type="file"
                  className="sr-only"
                  accept={(file.purpose === "logo" ? IMAGE : DOCS).join(",")}
                  aria-labelledby={`${id}-file`}
                  aria-describedby={errors.file ? `${id}-file-err` : undefined}
                  disabled={busy !== null}
                  onChange={(e) => {
                    const chosen = e.target.files?.[0];
                    if (chosen) void upload(chosen);
                  }}
                />
              </label>
            </div>
            {errors.file && (
              <p id={`${id}-file-err`} className="mt-1.5 text-sm font-medium text-error">
                {errors.file}
              </p>
            )}
          </div>
        )}

        <Field label={t("reason")} hint={t("reasonHint")} required error={errors.reason ?? null}>
          {({ id: inputId, describedBy, invalid }) => (
            <textarea
              id={inputId}
              rows={3}
              maxLength={500}
              className={cn(inputClass, "py-2.5")}
              value={reason}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>

        {reauth && (
          <div role="status" className="rounded-xl border border-line p-4">
            <p className="font-semibold text-ink">{t("reauth")}</p>
            {reauth === "needed" ? (
              <button
                type="button"
                className={cn(buttonClass.outline, "mt-3")}
                disabled={!maskedEmail}
                onClick={() =>
                  void sendSubmitReverifyCode().then((r) =>
                    r.ok ? setReauth("sent") : setFormError(tErr("unavailable")),
                  )
                }
              >
                {tReverify("send")}
              </button>
            ) : (
              <OtpStep
                maskedDestination={maskedEmail ?? ""}
                pending={false}
                error={null}
                onVerify={(code) =>
                  void verifySubmitReverifyCode({ code }).then((r) => {
                    if (!r.ok) return setFormError(tErr("not_authenticated"));
                    setReauth(null);
                    void send();
                  })
                }
                onResend={() => void sendSubmitReverifyCode()}
              />
            )}
          </div>
        )}

        {formError && (
          <p role="alert" className="text-sm font-medium text-error">
            {formError}
          </p>
        )}
      </div>
    </SidePanel>
  );
}
