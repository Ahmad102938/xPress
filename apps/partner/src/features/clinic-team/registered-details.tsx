"use client";

import { createContext, useContext, useRef, useState } from "react";
import { Check, Clock, Lock, Pencil } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  useFeedback,
} from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { FileDrop } from "@/features/portal-shell/ui/file-picker";
import type { ShopActionResult } from "@/features/shop/result";
import { INDIAN_STATE_CODES, type IndianStateCode } from "@acurexpress/core";
import type { LatLng } from "@acurexpress/ui/maps";
import { PinPicker } from "@/features/map-location/components/pin-picker";
import { createClient } from "@acurexpress/db/client";
import { prepareFile } from "@/features/documents/prepare-file";
import { requestClinicChange, withdrawClinicChange } from "./actions";
import { finalizeClinicLogo, startClinicLogo } from "./logo-actions";
import type { ClinicProfileData } from "./data";

/** UI-R2 T3: a dialog stays open while its form is sending (one send at a time; Escape and outside clicks wait). */
const BusyContext = createContext<((busy: boolean) => void) | null>(null);
function useBusy() {
  const report = useContext(BusyContext);
  const [busy, set] = useState(false);
  return [
    busy,
    (next: boolean) => {
      set(next);
      report?.(next);
    },
  ] as const;
}

type Kind = "name" | "phone" | "licence" | "address" | "logo";
type Change = ClinicProfileData["changes"][number];

/** The C2b-2 result handling shared by every request and withdrawal: an error toast, or a success toast and a refresh. */
function useChangeDone() {
  const tErr = useTranslations("portal.shop.errors");
  const router = useRouter();
  const { toast } = useFeedback();
  return (result: ShopActionResult, success: string): boolean => {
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
    router.refresh();
    return true;
  };
}

const pendingIn = (changes: Change[], kind: Kind) =>
  changes.find((c) => c.kind === kind && c.status === "pending");
const lastRejectedIn = (changes: Change[], kind: Kind) => {
  const last = changes.find((c) => c.kind === kind && c.status !== "pending");
  return last?.status === "rejected" ? last : null;
};

/**
 * UI-R2 (docs/specs/partner-ui-r2-clinic.md §7.3): logo, name, phone and address in one table. Each change goes
 * through HCQ review with the C2b-2 forms and actions, unchanged, opened in a dialog; a pending request can be
 * withdrawn. The licence has its own cell in the status strip (`LicenceAction`).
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
  const tT = useTranslations("portal.clinicProfile.table");
  const format = useFormatter();
  const done = useChangeDone();
  const [editing, setEditing] = useState<Kind | null>(null);
  const finish = (result: ShopActionResult) => {
    const ok = done(result, t("sent"));
    if (ok) setEditing(null);
    return ok;
  };
  const withdraw = async (id: string) =>
    done(await withdrawClinicChange({ workspaceId, id }), t("withdrawn"));
  const preview = logoPreview ?? { current: null, pending: null };

  const cellLabel = "text-xs font-medium text-body md:sr-only";
  const cell = "max-md:block md:px-4 md:py-3.5 md:align-middle";
  const rows: { kind: Exclude<Kind, "licence">; label: string }[] = [
    { kind: "logo", label: t("logoTitle") },
    { kind: "name", label: tP("name") },
    { kind: "phone", label: tP("phone") },
    { kind: "address", label: tP("address") },
  ];
  const valueOf = (kind: Exclude<Kind, "licence" | "logo">) =>
    kind === "name" ? data.name : kind === "phone" ? data.phone : data.address;
  const proposedText = (kind: Kind, c: Change) =>
    kind === "address"
      ? addressText(c.proposed)
      : kind === "logo"
        ? t("logoWaiting")
        : (c.proposed[kind] ?? "");

  return (
    <section
      aria-labelledby={`${workspaceId}-registered`}
      className="panel bg-panel p-4 md:p-5 xl:p-6"
    >
      <h2
        id={`${workspaceId}-registered`}
        className="flex items-center gap-2 text-lg font-semibold text-ink"
      >
        <Lock aria-hidden="true" className="size-5 text-brand-blue" />
        {tP("readOnlyTitle")}
      </h2>
      <p className="mt-1 text-sm text-body">{t("intro")}</p>
      <table className="mt-3 w-full border-collapse text-sm max-md:block md:mt-4">
        <thead className="max-md:sr-only">
          <tr className="border-b border-line text-left text-xs font-medium text-body">
            <th scope="col" className="px-4 py-2 font-medium">
              {tT("detail")}
            </th>
            <th scope="col" className="px-4 py-2 font-medium">
              {tT("current")}
            </th>
            <th scope="col" className="px-4 py-2 font-medium">
              {tT("status")}
            </th>
            <th scope="col" className="px-4 py-2 text-right font-medium">
              {tT("action")}
            </th>
          </tr>
        </thead>
        <tbody className="max-md:grid max-md:gap-3">
          {rows.map(({ kind, label }) => {
            const pending = pendingIn(data.changes, kind);
            const rejected = lastRejectedIn(data.changes, kind);
            return (
              <tr
                key={kind}
                id={kind === "logo" ? "clinic-logo" : undefined}
                className="scroll-mt-24 border-line max-md:grid max-md:gap-2 max-md:rounded-xl max-md:border max-md:p-4 md:border-b md:last:border-b-0"
              >
                <th scope="row" className={`${cell} text-left font-semibold text-ink`}>
                  {label}
                </th>
                <td className={`${cell} text-ink`}>
                  <span className={cellLabel}>{tT("current")}: </span>
                  {kind === "logo" ? (
                    preview.current ? (
                      <LogoImg src={preview.current} alt={t("logoCurrent")} />
                    ) : (
                      <span className="text-body">{t("logoNone")}</span>
                    )
                  ) : (
                    <span className="[overflow-wrap:anywhere]">{valueOf(kind) || "—"}</span>
                  )}
                </td>
                <td className={cell}>
                  <span className={cellLabel}>{tT("status")}: </span>
                  {pending ? (
                    <span className="grid gap-1">
                      <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-tint-amber px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-warning">
                        <Clock aria-hidden="true" className="size-3.5" />
                        {pending.requestedAt
                          ? tT("underReviewOn", {
                              date: format.dateTime(new Date(pending.requestedAt), {
                                dateStyle: "medium",
                              }),
                            })
                          : tT("underReview")}
                      </span>
                      {kind === "logo" && preview.pending ? (
                        <LogoImg src={preview.pending} alt={t("logoPending")} />
                      ) : (
                        <span className="text-xs [overflow-wrap:anywhere] text-body">
                          {tT("asked", { value: proposedText(kind, pending) })}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-page px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-ink">
                      <Check aria-hidden="true" className="size-3.5" />
                      {tT("noPending")}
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
                    <WithdrawButton label={label} onWithdraw={() => withdraw(pending.id)} />
                  ) : kind === "logo" ? (
                    <ChangeDialog
                      label={label}
                      trigger={t("logoUpload")}
                      current={
                        preview.current ? (
                          <LogoImg src={preview.current} alt={t("logoCurrent")} />
                        ) : (
                          t("logoNone")
                        )
                      }
                      open={editing === "logo"}
                      onOpenChange={(next) => setEditing(next ? "logo" : null)}
                    >
                      <LogoForm
                        workspaceId={workspaceId}
                        onCancel={() => setEditing(null)}
                        onRequest={async (fileId) =>
                          finish(await requestClinicChange({ workspaceId, kind: "logo", fileId }))
                        }
                      />
                    </ChangeDialog>
                  ) : (
                    <ChangeDialog
                      label={label}
                      current={valueOf(kind) || "—"}
                      wide={kind === "address"}
                      open={editing === kind}
                      onOpenChange={(next) => setEditing(next ? kind : null)}
                    >
                      {kind === "address" ? (
                        <AddressForm
                          workspaceId={workspaceId}
                          initial={data.addressParts}
                          pin={data.pin}
                          nonce={nonce}
                          onCancel={() => setEditing(null)}
                          onSend={async (v) =>
                            finish(
                              await requestClinicChange({ workspaceId, kind: "address", ...v }),
                            )
                          }
                        />
                      ) : (
                        <ChangeForm
                          kind={kind}
                          label={label}
                          onCancel={() => setEditing(null)}
                          onSend={async (v) =>
                            finish(
                              await requestClinicChange(
                                kind === "name"
                                  ? { workspaceId, kind, name: v.value }
                                  : { workspaceId, kind, phone: v.value },
                              ),
                            )
                          }
                        />
                      )}
                    </ChangeDialog>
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

/** The licence's change request (status strip): Withdraw while one is pending, otherwise the C2b-2 form in a dialog. */
export function LicenceAction({
  workspaceId,
  data,
}: {
  workspaceId: string;
  data: ClinicProfileData;
}) {
  const t = useTranslations("portal.clinicChanges");
  const done = useChangeDone();
  const [open, setOpen] = useState(false);
  const pending = pendingIn(data.changes, "licence");
  const rejected = lastRejectedIn(data.changes, "licence");
  const l = data.licence;
  return (
    <div className="grid gap-2">
      {pending ? (
        <div className="grid gap-2 rounded-xl bg-tint-blue-soft p-3 text-sm ring-1 ring-line">
          <p className="text-ink">{t("pendingLicence")}</p>
          <WithdrawButton
            label={t("licenceTitle")}
            onWithdraw={async () =>
              done(await withdrawClinicChange({ workspaceId, id: pending.id }), t("withdrawn"))
            }
          />
        </div>
      ) : (
        <ChangeDialog
          label={t("licenceTitle")}
          trigger={t("updateLicence")}
          current={[l.number, l.authority].filter(Boolean).join(" · ") || "—"}
          open={open}
          onOpenChange={setOpen}
        >
          <LicenceForm
            initial={l}
            onCancel={() => setOpen(false)}
            onSend={async (v) => {
              const ok = done(
                await requestClinicChange({ workspaceId, kind: "licence", ...v }),
                t("sent"),
              );
              if (ok) setOpen(false);
              return ok;
            }}
          />
        </ChangeDialog>
      )}
      {rejected?.decisionReason && !pending && (
        <p className="text-xs text-body">{t("rejected", { reason: rejected.decisionReason })}</p>
      )}
    </div>
  );
}

/** A change request in a dialog: the current value in a tinted panel above the (unchanged) form. */
function ChangeDialog({
  label,
  trigger,
  current,
  wide = false,
  open,
  onOpenChange,
  children,
}: {
  label: string;
  /** The button text; "Request a change" by default. */
  trigger?: string;
  current: React.ReactNode;
  /** The address form has a map: a wider dialog. */
  wide?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}) {
  const t = useTranslations("portal.clinicChanges");
  const tT = useTranslations("portal.clinicProfile.table");
  const tUi = useTranslations("portal.ui");
  const [busy, setBusy] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        onOpenChange(next);
      }}
    >
      <DialogTrigger asChild>
        <button type="button" className={`${buttonClass.outline} max-md:w-full`}>
          <Pencil aria-hidden="true" className="size-4" />
          {trigger ?? t("request")}
          {!trigger && <span className="sr-only">: {label}</span>}
        </button>
      </DialogTrigger>
      <DialogContent
        closeLabel={tUi("close")}
        className={`${wide ? "max-w-[640px]" : "max-w-[520px]"} max-h-[90dvh] gap-4 overflow-y-auto p-4 sm:p-6`}
        onOpenAutoFocus={(e) => {
          // Start on the first field, not the close button.
          const first = body.current?.querySelector<HTMLElement>("input, select, textarea");
          if (first) {
            e.preventDefault();
            first.focus();
          }
        }}
      >
        <div className="grid gap-1 pr-10">
          <DialogTitle>{tT("dialogTitle", { detail: label })}</DialogTitle>
          <DialogDescription>{t("reviewHint")}</DialogDescription>
        </div>
        <div className="rounded-xl border border-line bg-page px-4 py-3 text-sm">
          <p className="text-xs font-medium text-body">{tT("current")}</p>
          <div className="mt-0.5 font-semibold [overflow-wrap:anywhere] text-ink">{current}</div>
        </div>
        <div ref={body}>
          <BusyContext.Provider value={setBusy}>{children}</BusyContext.Provider>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function WithdrawButton({
  label,
  onWithdraw,
}: {
  label: string;
  onWithdraw: () => Promise<boolean>;
}) {
  const t = useTranslations("portal.clinicChanges");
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

function LogoImg({ src, alt }: { src: string; alt: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a 60 s signed link; next/image cannot optimise it
    <img
      src={src}
      alt={alt}
      className="size-16 rounded-lg border border-line bg-panel object-contain"
    />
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
  const [busy, setBusy] = useBusy();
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
      <Field label={t("newValue", { field: label })} required error={error}>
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
      <div className="flex flex-col-reverse gap-2 border-t border-line pt-3 sm:flex-row sm:justify-end md:pt-4">
        <button type="button" className={buttonClass.outline} disabled={busy} onClick={onCancel}>
          {t("cancel")}
        </button>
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
  const [busy, setBusy] = useBusy();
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
      <div className="flex flex-col-reverse gap-2 border-t border-line pt-3 sm:flex-row sm:justify-end md:pt-4">
        <button type="button" className={buttonClass.outline} disabled={busy} onClick={onCancel}>
          {t("cancel")}
        </button>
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
  const [busy, setBusy] = useBusy();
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
      <div className="flex flex-col-reverse gap-2 border-t border-line pt-3 sm:flex-row sm:justify-end md:pt-4">
        <button type="button" className={buttonClass.outline} disabled={busy} onClick={onCancel}>
          {t("cancel")}
        </button>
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
  );
}

/** C2b-3c: choose a logo (JPEG or PNG up to 2 MB), upload it and send it for HCQ review; same flow as before. */
function LogoForm({
  workspaceId,
  onCancel,
  onRequest,
}: {
  workspaceId: string;
  onCancel: () => void;
  onRequest: (fileId: string) => Promise<boolean>;
}) {
  const t = useTranslations("portal.clinicChanges");
  const tErr = useTranslations("portal.shop.errors");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const message = (key: string) =>
    tErr.has(key as never) ? tErr(key as never) : tErr("unavailable");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return setError(t("logoInvalid"));
    setBusy(true);
    setError(null);
    try {
      const prepared = await prepareFile(file, ["image/jpeg", "image/png"], "display");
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
    }
  };
  return (
    <form noValidate onSubmit={submit} className="grid gap-3">
      <Field label={t("logoFile")} required hint={t("logoHint")} error={error}>
        {({ id, describedBy, invalid }) => (
          <FileDrop
            id={id}
            file={file}
            onChange={(next) => {
              setFile(next);
              setError(null);
            }}
            accept="image/jpeg,image/png"
            describedBy={describedBy}
            invalid={invalid}
          />
        )}
      </Field>
      <div className="flex flex-col-reverse gap-2 border-t border-line pt-3 sm:flex-row sm:justify-end md:pt-4">
        <button type="button" className={buttonClass.outline} disabled={busy} onClick={onCancel}>
          {t("cancel")}
        </button>
        <button
          type="submit"
          className={buttonClass.primary}
          disabled={busy}
          aria-busy={busy || undefined}
        >
          {busy ? t("logoUploading") : t("send")}
        </button>
      </div>
    </form>
  );
}
