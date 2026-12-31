"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { field, fieldLabel } from "@/lib/ui";
import {
  addAdjustment,
  confirmPayout,
  excludeOfferVisit,
  issueWeek,
  settleStatement,
} from "./actions";

/** C8a: Issue the week's statements (at the rate shown). */
export function IssueButton({ weekStart, feeBps }: { weekStart: string; feeBps: number }) {
  const t = useTranslations("settlements");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" className="min-h-11">
          {t("issue")}
        </Button>
      }
      title={t("issueTitle")}
      body={t("issueBody", { rate: (feeBps / 100).toFixed(2) })}
      confirmLabel={t("issue")}
      pending={pending}
      error={error}
      onConfirm={(_r, close) =>
        start(async () => {
          const r = await issueWeek({ weekStart, feeBps });
          if (!r.ok)
            return setError(
              t.has(`errors.${r.error}` as never)
                ? t(`errors.${r.error}` as never)
                : t("errors.unavailable"),
            );
          setError(null);
          close();
          router.refresh();
        })
      }
    />
  );
}

/** C8a: Mark one statement settled with the date and the bank reference. */
export function SettleForm({
  id,
  clinic,
  today,
  payout = false,
}: {
  id: string;
  clinic: string;
  today: string;
  /** OF1: HCQ pays the clinic. This only records it; a second person confirms. */
  payout?: boolean;
}) {
  const t = useTranslations("settlements");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [date, setDate] = useState(today);
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="grid gap-2 sm:flex sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await settleStatement({ id, settledOn: date, reference });
          if (!r.ok)
            return setError(
              t.has(`errors.${r.error}` as never)
                ? t(`errors.${r.error}` as never)
                : t("errors.unavailable"),
            );
          setError(null);
          router.refresh();
        });
      }}
    >
      <label className={fieldLabel}>
        {t("paidOn")}
        <input
          type="date"
          className={field}
          value={date}
          max={today}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      <label className={fieldLabel}>
        {t("reference")}
        <input
          className={field}
          value={reference}
          maxLength={40}
          onChange={(e) => setReference(e.target.value)}
        />
      </label>
      <Button type="submit" variant="outline" className="min-h-11" disabled={pending}>
        {t(payout ? "recordPayout" : "markSettled")}
        <span className="sr-only">: {clinic}</span>
      </Button>
      {error && (
        <p role="alert" className="text-sm font-semibold text-error">
          {error}
        </p>
      )}
    </form>
  );
}

type Errors = ReturnType<typeof useTranslations<"settlements">>;
const errorText = (t: Errors, key: string) =>
  t.has(`errors.${key}` as never) ? t(`errors.${key}` as never) : t("errors.unavailable");

/** OF1: the second person confirms HCQ's payment to a clinic. */
export function ConfirmPayout({
  id,
  clinic,
  amount,
  on,
  reference,
}: {
  id: string;
  clinic: string;
  amount: string;
  on: string;
  reference: string;
}) {
  const t = useTranslations("settlements");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" className="min-h-11">
          {t("confirmPayout")}
          <span className="sr-only">: {clinic}</span>
        </Button>
      }
      title={t("confirmTitle")}
      body={t("confirmBody", { amount, date: on, reference })}
      confirmLabel={t("confirmPayout")}
      pending={pending}
      error={error}
      onConfirm={(_r, close) =>
        start(async () => {
          const r = await confirmPayout({ id, reference });
          if (!r.ok) return setError(errorText(t, r.error));
          setError(null);
          close();
          router.refresh();
        })
      }
    />
  );
}

/** OF1: before issue, leave one offer visit out of the repayment. */
export function ExcludeVisit({
  id,
  reference,
  reasonMinChars,
}: {
  id: string;
  reference: string;
  reasonMinChars: number;
}) {
  const t = useTranslations("settlements");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" className="min-h-11">
          {t("visitsPage.exclude")}
          <span className="sr-only">: {reference}</span>
        </Button>
      }
      title={t("visitsPage.excludeTitle")}
      body={t("visitsPage.excludeBody", { reference })}
      confirmLabel={t("visitsPage.exclude")}
      reasonMinChars={reasonMinChars}
      pending={pending}
      error={error}
      onConfirm={(reason, close) =>
        start(async () => {
          const r = await excludeOfferVisit({ id, reason });
          if (!r.ok) return setError(errorText(t, r.error));
          setError(null);
          close();
          router.refresh();
        })
      }
    />
  );
}

/** OF1: after issue, a correction that goes into the clinic's next statement. */
export function AdjustVisit({ id, reference }: { id: string; reference: string }) {
  const t = useTranslations("settlements");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [up, setUp] = useState(true);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <details className="group">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-brand-blue">
        {t("visitsPage.adjust")}
        <span className="sr-only">: {reference}</span>
      </summary>
      <form
        className="mt-2 grid max-w-md gap-3"
        aria-label={t("visitsPage.adjustTitle", { reference })}
        onSubmit={(e) => {
          e.preventDefault();
          if (pending) return;
          start(async () => {
            const rupees = /^\d{1,6}$/.test(amount.trim()) ? Number(amount) : 0;
            const r = await addAdjustment({ id, rupees: up ? rupees : -rupees, reason });
            if (!r.ok) return setError(errorText(t, r.error));
            setError(null);
            setAmount("");
            setReason("");
            router.refresh();
          });
        }}
      >
        <p className="text-sm text-body">{t("visitsPage.adjustBody")}</p>
        <fieldset>
          <legend className="text-sm font-semibold text-ink">{t("visitsPage.direction")}</legend>
          {[true, false].map((v) => (
            <label key={String(v)} className="flex min-h-11 items-center gap-2 text-ink">
              <input
                type="radio"
                name={`direction-${id}`}
                className="size-5 accent-brand-blue"
                checked={up === v}
                onChange={() => setUp(v)}
              />
              {t(v ? "visitsPage.toClinic" : "visitsPage.toHcq")}
            </label>
          ))}
        </fieldset>
        <label className={fieldLabel}>
          {t("visitsPage.amount")}
          <input
            className={field}
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label className={fieldLabel}>
          {t("visitsPage.reason")}
          <textarea
            className={`${field} min-h-20 py-2`}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="text-sm font-semibold text-error">
            {error}
          </p>
        )}
        <Button type="submit" variant="outline" className="min-h-11" disabled={pending}>
          {t("visitsPage.add")}
        </Button>
      </form>
    </details>
  );
}
