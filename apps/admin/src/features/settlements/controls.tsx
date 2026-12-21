"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { field, fieldLabel } from "@/lib/ui";
import { issueWeek, settleStatement } from "./actions";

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
export function SettleForm({ id, clinic, today }: { id: string; clinic: string; today: string }) {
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
        {t("settledOn")}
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
        {t("markSettled")}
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
