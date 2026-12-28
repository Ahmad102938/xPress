"use client";

import { useState } from "react";
import { Landmark, Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@acurexpress/ui";
import { useNotConnected } from "@/features/portal-shell/not-connected";
import { ExamplePill } from "@/features/portal-shell/ui/example-section";
import { SoonPill } from "@/features/portal-shell/ui/soon";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";

/**
 * Payout account: masked ending digits only. The update dialog is write-only (never prefilled, never
 * shows a stored number) and submits through notConnected(). No bank names.
 */
/**
 * S-UI1 §6.6 `example`: a shop's payout account before payouts exist. "Example Bank", the Example pill,
 * and no bank-details form (nothing would store what a partner typed).
 */
export function PayoutCard({
  maskedEnding,
  example = false,
}: {
  maskedEnding: string | null;
  example?: boolean;
}) {
  const t = useTranslations("portal.earnings");
  const tUi = useTranslations("portal.ui");
  const notConnected = useNotConnected();
  const [open, setOpen] = useState(false);
  const empty = { holder: "", account: "", confirm: "", ifsc: "" };
  const [v, setV] = useState(empty);
  const [tried, setTried] = useState(false);
  const req = (s: string) => (tried && !s.trim() ? t("fieldRequired") : null);
  const mismatch =
    tried && v.account && v.confirm && v.account !== v.confirm ? t("accountMismatch") : null;
  if (example)
    return (
      <Card
        id="payout"
        title={t("payoutTitle")}
        icon={Landmark}
        className="h-full"
        action={<ExamplePill />}
      >
        <div className="rounded-xl bg-tint-blue-soft p-4 ring-1 ring-line">
          <p className="font-semibold text-ink">{t("exampleBank")}</p>
          <p className="text-sm text-body tabular-nums">
            {t("payoutMasked", { digits: maskedEnding ?? "0000" })}
          </p>
        </div>
        <p className="mt-3 flex items-start gap-2 text-sm text-body">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t("payoutNote")}
        </p>
        <p className="mt-3 flex min-h-11 items-center justify-between gap-2 rounded-xl bg-page px-3 text-sm font-semibold text-body md:mt-4">
          {t("updatePayout")}
          <SoonPill />
        </p>
      </Card>
    );
  return (
    <Card id="payout" title={t("payoutTitle")} icon={Landmark} className="h-full">
      <div className="rounded-xl bg-tint-blue-soft p-4 ring-1 ring-line">
        <p className="text-base font-semibold text-ink tabular-nums">
          {maskedEnding ? t("payoutMasked", { digits: maskedEnding }) : t("payoutNone")}
        </p>
      </div>
      <p className="mt-3 flex items-start gap-2 text-sm text-body">
        <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {t("payoutNote")}
      </p>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) {
            setV(empty);
            setTried(false);
          }
        }}
      >
        <DialogTrigger className={`${buttonClass.secondary} mt-3 w-full md:mt-4`}>
          {t("updatePayout")}
        </DialogTrigger>
        <DialogContent closeLabel={tUi("close")} className="max-w-lg">
          <DialogTitle>{t("payoutDialogTitle")}</DialogTitle>
          <DialogDescription>{t("payoutDialogBody")}</DialogDescription>
          <div className="grid gap-4">
            <Field label={t("accountHolder")} required error={req(v.holder)}>
              {({ id, describedBy, invalid }) => (
                <input
                  id={id}
                  className={inputClass}
                  autoComplete="off"
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                  value={v.holder}
                  onChange={(e) => setV({ ...v, holder: e.target.value })}
                />
              )}
            </Field>
            <Field label={t("accountNumber")} required error={req(v.account)}>
              {({ id, describedBy, invalid }) => (
                <input
                  id={id}
                  inputMode="numeric"
                  autoComplete="off"
                  className={inputClass}
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                  value={v.account}
                  onChange={(e) => setV({ ...v, account: e.target.value.replace(/\D/g, "") })}
                />
              )}
            </Field>
            <Field label={t("confirmAccount")} required error={req(v.confirm) ?? mismatch}>
              {({ id, describedBy, invalid }) => (
                <input
                  id={id}
                  inputMode="numeric"
                  autoComplete="off"
                  className={inputClass}
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                  value={v.confirm}
                  onPaste={(e) => e.preventDefault()}
                  onChange={(e) => setV({ ...v, confirm: e.target.value.replace(/\D/g, "") })}
                />
              )}
            </Field>
            <Field label={t("ifsc")} required error={req(v.ifsc)}>
              {({ id, describedBy, invalid }) => (
                <input
                  id={id}
                  autoComplete="off"
                  className={`${inputClass} uppercase`}
                  maxLength={11}
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                  value={v.ifsc}
                  onChange={(e) => setV({ ...v, ifsc: e.target.value.toUpperCase() })}
                />
              )}
            </Field>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setOpen(false)} className={buttonClass.outline}>
              {tUi("cancel")}
            </button>
            <button
              type="button"
              className={buttonClass.primary}
              onClick={() => {
                setTried(true);
                if (
                  !v.holder.trim() ||
                  !v.account ||
                  !v.confirm ||
                  !v.ifsc.trim() ||
                  v.account !== v.confirm
                )
                  return;
                setOpen(false);
                notConnected();
              }}
            >
              {tUi("save")}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
