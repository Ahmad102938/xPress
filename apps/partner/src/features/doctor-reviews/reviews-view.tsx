"use client";

import { useId, useRef, useState } from "react";
import { Flag, MessageSquareText } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { REVIEW_REPORT_CODES } from "@acurexpress/core";
import { useFeedback } from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { EmptyState } from "@/features/portal-shell/ui/empty-state";
import { reportReview } from "./actions";
import type { DoctorReviewRow } from "./data";

/** DP4: the doctor reads the published reviews and can report one to HCQ. Reviews cannot be edited or removed here. */
export function DoctorReviewsView({
  workspaceId,
  reviews,
}: {
  workspaceId: string;
  reviews: DoctorReviewRow[];
}) {
  const t = useTranslations("portal.doctorReviews");
  return (
    <Card title={t("published")} description={t("rules")} icon={MessageSquareText}>
      {reviews.length === 0 ? (
        <EmptyState compact illustration="mailbox" title={t("empty")} />
      ) : (
        <ul className="divide-y divide-line">
          {reviews.map((r) => (
            <Review key={`${r.id}:${r.version}`} workspaceId={workspaceId} r={r} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function Review({ workspaceId, r }: { workspaceId: string; r: DoctorReviewRow }) {
  const t = useTranslations("portal.doctorReviews");
  const format = useFormatter();
  const router = useRouter();
  const { toast } = useFeedback();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const name = r.name ?? t("patient");
  const month = format.dateTime(new Date(`${r.month}-01T12:00:00+05:30`), {
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

  const send = async (form: HTMLFormElement) => {
    const code = new FormData(form).get("code");
    if (typeof code !== "string") {
      setMissing(true);
      form.querySelector<HTMLInputElement>("input")?.focus();
      return;
    }
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    const result = await reportReview({ workspaceId, id: r.id, version: r.version, code }).catch(
      () => ({ ok: false, error: "unavailable" }) as const,
    );
    sending.current = false;
    setBusy(false);
    if (result.ok) {
      setOpen(false);
      toast({ variant: "success", title: t("sent") });
      router.refresh();
    } else
      toast({
        variant: "error",
        title: t("errorTitle"),
        description: t(`errors.${result.error}`),
      });
  };

  return (
    <li className="grid gap-2 py-3 md:py-4">
      <p className="flex flex-wrap items-center gap-x-2 text-sm">
        <span className="font-semibold break-words text-ink">{name}</span>
        <span className="text-body">
          {t("verified")} · {month}
        </span>
      </p>
      <p className="max-w-[70ch] text-sm leading-6 break-words text-ink">{r.body}</p>
      {r.reportState ? (
        <p className="flex items-center gap-1.5 text-sm font-semibold text-body">
          <Flag aria-hidden="true" className="size-4 shrink-0" />
          {t(`state.${r.reportState}`)}
        </p>
      ) : (
        <button
          ref={trigger}
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-form`}
          className={`${buttonClass.link} w-fit`}
          onClick={() => {
            setOpen((v) => !v);
            setMissing(false);
          }}
        >
          <Flag aria-hidden="true" className="size-4" />
          {t("report")}
          <span className="sr-only">
            : {name}, {month}
          </span>
        </button>
      )}
      {open && !r.reportState && (
        <form
          id={`${id}-form`}
          noValidate
          className="grid gap-2 rounded-xl border border-line p-3 md:p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void send(e.currentTarget);
          }}
        >
          <fieldset aria-describedby={missing ? `${id}-err` : undefined}>
            <legend className="text-sm font-semibold text-ink">{t("reportTitle")}</legend>
            <div className="mt-1 grid">
              {REVIEW_REPORT_CODES.map((code) => (
                <label
                  key={code}
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-ink"
                >
                  <input
                    type="radio"
                    name="code"
                    value={code}
                    onChange={() => setMissing(false)}
                    className="size-5 shrink-0 accent-brand-blue"
                  />
                  {t(`codes.${code}`)}
                </label>
              ))}
            </div>
          </fieldset>
          {missing && (
            <p id={`${id}-err`} role="alert" className="text-sm font-semibold text-error">
              {t("choose")}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={buttonClass.primary} aria-busy={busy || undefined}>
              {t("send")}
            </button>
            <button
              type="button"
              className={buttonClass.outline}
              onClick={() => {
                setOpen(false);
                trigger.current?.focus();
              }}
            >
              {t("cancel")}
            </button>
          </div>
        </form>
      )}
    </li>
  );
}
