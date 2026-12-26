"use client";

import { useRef, useState } from "react";
import { BadgeCheck, FileBadge, Lock } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { StatusBadge, type Tone } from "@/features/portal-shell/ui/status-badge";
import type { ShopActionResult } from "@/features/shop/result";
import { INDIAN_STATE_CODES, type IndianStateCode } from "@acurexpress/core";
import type { LatLng } from "@acurexpress/ui/maps";
import { PinPicker } from "@/features/map-location/components/pin-picker";
import { createClient } from "@acurexpress/db/client";
import { prepareFile } from "@/features/documents/prepare-file";
import { requestClinicChange, withdrawClinicChange } from "./actions";
import { finalizeClinicLogo, startClinicLogo } from "./logo-actions";
import type { ClinicProfileData } from "./data";

type Kind = "name" | "phone" | "licence" | "address" | "logo";
const LICENCE_TONE: Record<ClinicProfileData["licence"]["status"], Tone> = {
  valid: "success",
  no_expiry: "neutral",
  due_soon: "warning",
  expired: "danger",
  unknown: "neutral",
};

/**
 * C2b-2: name, main phone and licence details change only through HCQ review. Each row shows the current
 * value, a pending request (Withdraw) or the last rejection reason, and "Request a change".
 */
export function RegisteredDetails({
  workspaceId,
  data,
  nonce,
  logoPreview,
}: {
  workspaceId: string;
  data: ClinicProfileData;
  /** C2b-3a: the page's CSP nonce for the map in the address form. */
  nonce?: string;
  /** C2b-3c: 60 s preview links of the current and the pending logo. */
  logoPreview?: { current: string | null; pending: string | null };
}) {
  const t = useTranslations("portal.clinicChanges");
  const tP = useTranslations("portal.clinicProfile");
  const tErr = useTranslations("portal.shop.errors");
  const format = useFormatter();
  const router = useRouter();
  const { toast } = useFeedback();
  const [editing, setEditing] = useState<Kind | null>(null);

  const done = (result: ShopActionResult, success: string): boolean => {
    if (!result.ok) {
      const key = result.error === "invalid_field" ? "invalid_input" : result.error;
      toast({
        variant: "error",
        title: tErr("title"),
        description: tErr((tErr.has(key as never) ? key : "unavailable") as never),
      });
      return false;
    }
    toast({ variant: "success", title: success });
    setEditing(null);
    router.refresh();
    return true;
  };
  const pendingOf = (kind: Kind) =>
    data.changes.find((c) => c.kind === kind && c.status === "pending");
  const lastRejected = (kind: Kind) => {
    const last = data.changes.find((c) => c.kind === kind && c.status !== "pending");
    return last?.status === "rejected" ? last : null;
  };
  const withdraw = async (id: string) =>
    done(await withdrawClinicChange({ workspaceId, id }), t("withdrawn"));

  const row = (kind: "name" | "phone", label: string, value: string) => {
    const pending = pendingOf(kind);
    const rejected = lastRejected(kind);
    return (
      <div className="grid gap-2 border-b border-line pb-4 last:border-b-0 last:pb-0">
        <p className="text-sm font-semibold text-ink">{label}</p>
        <p className="[overflow-wrap:anywhere] text-ink">{value || "—"}</p>
        {pending ? (
          <PendingLine
            text={t("pendingValue", { value: pending.proposed[kind] ?? "" })}
            onWithdraw={() => withdraw(pending.id)}
          />
        ) : editing === kind ? (
          <ChangeForm
            kind={kind}
            label={label}
            onCancel={() => setEditing(null)}
            onSend={async (v) =>
              done(
                await requestClinicChange(
                  kind === "name"
                    ? { workspaceId, kind, name: v.value }
                    : { workspaceId, kind, phone: v.value },
                ),
                t("sent"),
              )
            }
          />
        ) : (
          <button type="button" className={buttonClass.outline} onClick={() => setEditing(kind)}>
            {t("request")}
            <span className="sr-only">: {label}</span>
          </button>
        )}
        {rejected?.decisionReason && !pending && (
          <p className="text-sm text-body">{t("rejected", { reason: rejected.decisionReason })}</p>
        )}
      </div>
    );
  };

  const addressPending = pendingOf("address");
  const addressRejected = lastRejected("address");
  const l = data.licence;
  const licencePending = pendingOf("licence");
  const licenceRejected = lastRejected("licence");
  return (
    <div className="grid gap-5">
      <Card title={tP("readOnlyTitle")} icon={Lock} description={t("intro")}>
        <div className="grid gap-4 px-4 pb-5 sm:px-5">
          <LogoRow
            workspaceId={workspaceId}
            preview={logoPreview ?? { current: null, pending: null }}
            pending={pendingOf("logo")}
            rejected={lastRejected("logo")}
            onWithdraw={withdraw}
            onRequest={async (fileId) =>
              done(await requestClinicChange({ workspaceId, kind: "logo", fileId }), t("sent"))
            }
          />
          {row("name", tP("name"), data.name)}
          {row("phone", tP("phone"), data.phone)}
          <div className="grid gap-2">
            <p className="text-sm font-semibold text-ink">{tP("address")}</p>
            <p className="[overflow-wrap:anywhere] text-ink">{data.address || "—"}</p>
            {addressPending ? (
              <PendingLine
                text={t("pendingValue", { value: addressText(addressPending.proposed) })}
                onWithdraw={() => withdraw(addressPending.id)}
              />
            ) : editing === "address" ? (
              <AddressForm
                workspaceId={workspaceId}
                initial={data.addressParts}
                pin={data.pin}
                nonce={nonce}
                onCancel={() => setEditing(null)}
                onSend={async (v) =>
                  done(await requestClinicChange({ workspaceId, kind: "address", ...v }), t("sent"))
                }
              />
            ) : (
              <button
                type="button"
                className={buttonClass.outline}
                onClick={() => setEditing("address")}
              >
                {t("requestAddress")}
              </button>
            )}
            {addressRejected?.decisionReason && !addressPending && (
              <p className="text-sm text-body">
                {t("rejected", { reason: addressRejected.decisionReason })}
              </p>
            )}
          </div>
          <p className="text-xs text-body">
            {tP("reference")}: {data.reference}
          </p>
        </div>
      </Card>
      <Card
        title={t("licenceTitle")}
        icon={FileBadge}
        action={
          <StatusBadge tone={LICENCE_TONE[l.status]} label={t(`licenceStatus.${l.status}`)} />
        }
      >
        <div className="grid gap-3 px-4 pb-5 text-sm sm:px-5">
          <dl className="grid gap-2">
            <div>
              <dt className="text-body">{t("licenceNumber")}</dt>
              <dd className="text-ink">{l.number ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-body">{t("licenceAuthority")}</dt>
              <dd className="text-ink">{l.authority ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-body">{t("licenceExpiry")}</dt>
              <dd className="text-ink">
                {l.expiresOn
                  ? format.dateTime(new Date(l.expiresOn), { dateStyle: "medium" })
                  : t("noExpiry")}
              </dd>
            </div>
          </dl>
          <p className="flex items-center gap-1.5 text-ink">
            {l.verifiedOn ? (
              <>
                <BadgeCheck aria-hidden="true" className="size-4 text-green-ink" />
                {t("verifiedOn", {
                  date: format.dateTime(new Date(l.verifiedOn), { dateStyle: "medium" }),
                })}
              </>
            ) : (
              t("notVerified")
            )}
          </p>
          {licencePending ? (
            <PendingLine
              text={t("pendingLicence")}
              onWithdraw={() => withdraw(licencePending.id)}
            />
          ) : editing === "licence" ? (
            <LicenceForm
              initial={l}
              onCancel={() => setEditing(null)}
              onSend={async (v) =>
                done(await requestClinicChange({ workspaceId, kind: "licence", ...v }), t("sent"))
              }
            />
          ) : (
            <button
              type="button"
              className={buttonClass.outline}
              onClick={() => setEditing("licence")}
            >
              {t("updateLicence")}
            </button>
          )}
          {licenceRejected?.decisionReason && !licencePending && (
            <p className="text-body">{t("rejected", { reason: licenceRejected.decisionReason })}</p>
          )}
        </div>
      </Card>
    </div>
  );
}

function PendingLine({ text, onWithdraw }: { text: string; onWithdraw: () => Promise<boolean> }) {
  const t = useTranslations("portal.clinicChanges");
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
  kind,
  label,
  onCancel,
  onSend,
}: {
  kind: "name" | "phone";
  label: string;
  onCancel: () => void;
  onSend: (v: { value: string }) => Promise<boolean>;
}) {
  const t = useTranslations("portal.clinicChanges");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = value.trim();
    const ok =
      kind === "name"
        ? v.length >= 2 && v.length <= 120
        : /^(\+91)?[6-9]\d{9}$/.test(v.replace(/[\s-]/g, ""));
    if (!ok) return setError(kind === "name" ? t("nameInvalid") : t("phoneInvalid"));
    setError(null);
    setBusy(true);
    await onSend({ value: v });
    setBusy(false);
  };
  return (
    <form noValidate onSubmit={submit} className="grid gap-3">
      <Field label={t("newValue", { field: label })} required error={error} hint={t("reviewHint")}>
        {({ id, describedBy, invalid }) => (
          <input
            id={id}
            className={inputClass}
            value={value}
            inputMode={kind === "phone" ? "tel" : undefined}
            type={kind === "phone" ? "tel" : "text"}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            aria-required="true"
            onChange={(e) => setValue(e.target.value)}
          />
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.primary} disabled={busy}>
          {t("send")}
        </button>
        <button type="button" className={buttonClass.outline} onClick={onCancel}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}

function LicenceForm({
  initial,
  onCancel,
  onSend,
}: {
  initial: ClinicProfileData["licence"];
  onCancel: () => void;
  onSend: (v: { number: string; authority: string; expiresOn: string }) => Promise<boolean>;
}) {
  const t = useTranslations("portal.clinicChanges");
  const [v, setV] = useState({
    number: initial.number ?? "",
    authority: initial.authority ?? "",
    expiresOn: initial.expiresOn ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (v.number.trim().length < 2 || v.number.trim().length > 60)
      next.number = t("licenceNumberInvalid");
    if (v.authority.trim().length < 2 || v.authority.trim().length > 120)
      next.authority = t("licenceAuthorityInvalid");
    if (v.expiresOn && v.expiresOn <= new Date().toISOString().slice(0, 10))
      next.expiresOn = t("licenceExpiryInvalid");
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    await onSend({
      number: v.number.trim(),
      authority: v.authority.trim(),
      expiresOn: v.expiresOn,
    });
    setBusy(false);
  };
  const input = (key: "number" | "authority" | "expiresOn", label: string, required: boolean) => (
    <Field label={label} required={required} error={errors[key] ?? null}>
      {({ id, describedBy, invalid }) => (
        <input
          id={id}
          type={key === "expiresOn" ? "date" : "text"}
          className={inputClass}
          value={v[key]}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          aria-required={required || undefined}
          onChange={(e) => setV({ ...v, [key]: e.target.value })}
        />
      )}
    </Field>
  );
  return (
    <form noValidate onSubmit={submit} className="grid gap-3">
      {input("number", t("licenceNumber"), true)}
      {input("authority", t("licenceAuthority"), true)}
      {input("expiresOn", t("licenceExpiryOptional"), false)}
      <p className="text-xs text-body">{t("reviewHint")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.primary} disabled={busy}>
          {t("send")}
        </button>
        <button type="button" className={buttonClass.outline} onClick={onCancel}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}

function addressText(v: Record<string, string | null>): string {
  return [v.line1, v.line2, v.landmark, v.city, v.pincode].filter(Boolean).join(", ");
}

type AddressValues = {
  line1: string;
  line2: string;
  landmark: string;
  city: string;
  stateCode: IndianStateCode;
  pincode: string;
  lat: number;
  lng: number;
};

/** C2b-3a: the new address and its pin, sent together for HCQ review. */
function AddressForm({
  workspaceId,
  initial,
  pin,
  nonce,
  onCancel,
  onSend,
}: {
  workspaceId: string;
  initial: ClinicProfileData["addressParts"];
  pin: LatLng | null;
  nonce?: string;
  onCancel: () => void;
  onSend: (v: AddressValues) => Promise<boolean>;
}) {
  const t = useTranslations("portal.clinicChanges");
  const tA = useTranslations("onboarding.address");
  const tStates = useTranslations("states");
  const [v, setV] = useState({ ...initial });
  const [point, setPoint] = useState<LatLng | null>(pin);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v, value: string) => setV({ ...v, [k]: value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    const line1 = v.line1.trim();
    if (line1.length < 3 || line1.length > 120) next.line1 = t("addressLineInvalid");
    if (v.line2.length > 120) next.line2 = t("addressLineInvalid");
    if (v.landmark.length > 120) next.landmark = t("addressLineInvalid");
    if (v.city.trim().length < 2 || v.city.trim().length > 60) next.city = t("cityInvalid");
    if (!(INDIAN_STATE_CODES as readonly string[]).includes(v.state_code))
      next.state_code = t("stateInvalid");
    if (!/^[1-9]\d{5}$/.test(v.pincode.trim())) next.pincode = t("pincodeInvalid");
    if (!point) next.pin = t("pinRequired");
    setErrors(next);
    if (Object.keys(next).length || !point) return;
    setBusy(true);
    await onSend({
      line1,
      line2: v.line2.trim(),
      landmark: v.landmark.trim(),
      city: v.city.trim(),
      stateCode: v.state_code as IndianStateCode,
      pincode: v.pincode.trim(),
      lat: Math.round(point.lat * 1e6) / 1e6,
      lng: Math.round(point.lng * 1e6) / 1e6,
    });
    setBusy(false);
  };
  const text = (
    k: "line1" | "line2" | "landmark" | "city" | "pincode",
    label: string,
    required: boolean,
  ) => (
    <Field label={label} required={required} error={errors[k] ?? null}>
      {({ id, describedBy, invalid }) => (
        <input
          id={id}
          className={inputClass}
          value={v[k]}
          inputMode={k === "pincode" ? "numeric" : undefined}
          maxLength={k === "pincode" ? 6 : 120}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          aria-required={required || undefined}
          onChange={(e) => set(k, e.target.value)}
        />
      )}
    </Field>
  );
  return (
    <form noValidate onSubmit={submit} className="grid gap-3">
      {text("line1", tA("line1"), true)}
      {text("line2", tA("line2"), false)}
      {text("landmark", tA("landmark"), false)}
      {text("city", tA("city"), true)}
      <Field label={tA("state")} required error={errors.state_code ?? null}>
        {({ id, describedBy, invalid }) => (
          <select
            id={id}
            className={inputClass}
            value={v.state_code}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            aria-required
            onChange={(e) => set("state_code", e.target.value)}
          >
            <option value="">{tA("selectState")}</option>
            {INDIAN_STATE_CODES.map((code) => (
              <option key={code} value={code}>
                {tStates(code)}
              </option>
            ))}
          </select>
        )}
      </Field>
      {text("pincode", tA("pincode"), true)}
      <div className="grid gap-1">
        <p className="text-sm font-semibold text-ink">{t("pinTitle")}</p>
        <p className="text-xs text-body">{t("pinHint")}</p>
        <PinPicker
          applicationId={workspaceId}
          value={point}
          onChange={setPoint}
          nonce={nonce}
          suggestFromAddress={false}
        />
        {errors.pin && (
          <p role="alert" className="text-sm font-semibold text-error">
            {errors.pin}
          </p>
        )}
      </div>
      <p className="text-xs text-body">{t("reviewHint")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.primary} disabled={busy}>
          {t("send")}
        </button>
        <button type="button" className={buttonClass.outline} onClick={onCancel}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}

type Change = ClinicProfileData["changes"][number];

/** C2b-3c: the clinic logo: current and pending previews, upload, request, withdraw. */
function LogoRow({
  workspaceId,
  preview,
  pending,
  rejected,
  onWithdraw,
  onRequest,
}: {
  workspaceId: string;
  preview: { current: string | null; pending: string | null };
  pending: Change | undefined;
  rejected: Change | null;
  onWithdraw: (id: string) => Promise<boolean>;
  onRequest: (fileId: string) => Promise<boolean>;
}) {
  const t = useTranslations("portal.clinicChanges");
  const tErr = useTranslations("portal.shop.errors");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const message = (key: string) =>
    tErr.has(key as never) ? tErr(key as never) : tErr("unavailable");
  const upload = async (chosen: File) => {
    setBusy(true);
    setError(null);
    try {
      const prepared = await prepareFile(chosen, ["image/jpeg", "image/png"], "display");
      if (!prepared.ok || prepared.size > 2_097_152) return setError(t("logoInvalid"));
      const mime = prepared.mime as "image/jpeg" | "image/png";
      const started = await startClinicLogo({ workspaceId, mime, size: prepared.size });
      if (!started.ok) return setError(message(started.error));
      const { error: uploadError } = await createClient()
        .storage.from("partner-documents")
        .uploadToSignedUrl(started.path, started.token, prepared.file, {
          contentType: mime,
          upsert: false,
        });
      if (uploadError) return setError(message("upload_missing"));
      const finished = await finalizeClinicLogo({ workspaceId, fileId: started.fileId, mime });
      if (!finished.ok) return setError(message(finished.error));
      await onRequest(started.fileId);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  const img = (src: string, alt: string) => (
    // eslint-disable-next-line @next/next/no-img-element -- a 60 s signed link; next/image cannot optimise it
    <img
      src={src}
      alt={alt}
      className="size-16 rounded-lg border border-line bg-panel object-contain"
    />
  );
  return (
    <div className="grid gap-2 border-b border-line pb-4">
      <p className="text-sm font-semibold text-ink">{t("logoTitle")}</p>
      <div className="flex flex-wrap items-center gap-3">
        {preview.current ? (
          img(preview.current, t("logoCurrent"))
        ) : (
          <p className="text-body">{t("logoNone")}</p>
        )}
      </div>
      {pending ? (
        <div className="grid gap-2">
          {preview.pending && img(preview.pending, t("logoPending"))}
          <PendingLine text={t("logoWaiting")} onWithdraw={() => onWithdraw(pending.id)} />
        </div>
      ) : (
        <div>
          <input
            ref={input}
            id={`${workspaceId}-logo`}
            type="file"
            accept="image/jpeg,image/png"
            className="sr-only"
            onChange={(e) => {
              const chosen = e.target.files?.[0];
              if (chosen) void upload(chosen);
            }}
          />
          <label
            htmlFor={`${workspaceId}-logo`}
            className={`${buttonClass.outline} cursor-pointer has-[:focus-visible]:ring-2`}
            aria-disabled={busy || undefined}
          >
            {busy ? t("logoUploading") : t("logoUpload")}
          </label>
          <p className="mt-1 text-xs text-body">{t("logoHint")}</p>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-error">
          {error}
        </p>
      )}
      {rejected?.decisionReason && !pending && (
        <p className="text-sm text-body">{t("rejected", { reason: rejected.decisionReason })}</p>
      )}
    </div>
  );
}
