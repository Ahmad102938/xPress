"use client";

import { useRef, useState, useTransition } from "react";
import { CircleCheck, CircleX, Clock, Eye } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { REVIEW_MAX, REVIEW_MIN } from "@acurexpress/core";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  cn,
  useFeedback,
} from "@acurexpress/ui";
import { Link, useRouter } from "@/i18n/navigation";
import { deleteReview, sendReview, type ReviewError } from "./actions";
import type { PatientReview } from "./data";

const ICON = { pending: Clock, approved: CircleCheck, rejected: CircleX } as const;
const TONE = {
  pending: "bg-tint-blue text-brand-blue",
  approved: "bg-tint-green text-green-ink",
  rejected: "bg-warning-bg text-amber-800",
} as const;
const ist = { timeZone: "Asia/Kolkata" } as const;

/** The length the database counts: white space collapsed. */
const lengthOf = (text: string) => [...text.normalize("NFC").trim().replace(/\s+/g, " ")].length;

/** DP4 §5: the patient's review of one completed visit: write, see where it stands, correct a rejected one, delete. */
export function ReviewCard({
  id,
  doctor,
  review,
}: {
  id: string;
  doctor: { reference: string; name: string };
  review: PatientReview;
}) {
  const t = useTranslations("appointments.review");
  const format = useFormatter();
  const router = useRouter();
  const { toast } = useFeedback();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(review.body ?? "");
  const [error, setError] = useState<ReviewError | "tooShort" | "tooLong" | "deleteFailed" | null>(
    null,
  );
  const [pending, start] = useTransition();
  const sending = useRef(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const count = lengthOf(body);
  const limits = { min: REVIEW_MIN, max: REVIEW_MAX };
  const until = format.dateTime(new Date(review.until), { dateStyle: "long", ...ist });

  const run = (what: "sent" | "deleted", action: () => ReturnType<typeof sendReview>) => {
    if (sending.current) return;
    sending.current = true;
    setError(null);
    const failure = (key: ReviewError) =>
      what === "deleted" && key === "unavailable" ? "deleteFailed" : key;
    start(async () => {
      try {
        const r = await action();
        if (r.ok) {
          setEditing(false);
          if (what === "deleted") setBody("");
          toast({ variant: "success", title: t(what) });
          router.refresh();
        } else setError(failure(r.error));
      } catch {
        setError(failure("unavailable")); // never arrived (offline): the text stays in the field
      } finally {
        sending.current = false;
      }
    });
  };
  const send = () => {
    if (count < REVIEW_MIN || count > REVIEW_MAX) {
      setError(count < REVIEW_MIN ? "tooShort" : "tooLong");
      field.current?.focus();
      return;
    }
    run("sent", () => sendReview({ id, body }));
  };

  const message = error && (
    <p id="review-error" role="alert" className="text-sm font-semibold text-error">
      {t(`errors.${error}`, limits)}
    </p>
  );
  const state = review.state;
  const writing = review.canWrite && (state === "none" || editing);

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="review-title" className="text-base font-bold text-ink">
          {state === "none" ? t("titleFor", { doctor: doctor.name }) : t("title")}
        </h2>
        {state !== "none" && <StateBadge state={state} text={t(`state.${state}`)} />}
      </div>

      {state !== "none" && (
        <div className="grid gap-2 text-sm text-body">
          <p>{t(`stateNote.${state}`)}</p>
          {state === "rejected" && review.rejectReason && (
            <p className="rounded-lg bg-warning-bg px-3 py-2 break-words text-ink">
              {review.rejectReason}
            </p>
          )}
          {!writing && <p className="leading-6 break-words text-ink">{review.body}</p>}
        </div>
      )}

      {writing && (
        <form
          noValidate
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <div className="flex gap-2.5 rounded-lg bg-tint-cream px-3 py-2.5 text-sm text-ink">
            <Eye aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
            <div id="review-warning">
              <p className="font-semibold">{t("warnTitle")}</p>
              <p>{t("warn")}</p>
            </div>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="review-text" className="text-sm font-semibold text-ink">
              {t("label")}
            </label>
            <p id="review-about" className="text-[13px] text-body md:text-sm">
              {t("about")}
            </p>
            <textarea
              ref={field}
              id="review-text"
              rows={5}
              value={body}
              aria-invalid={error ? true : undefined}
              aria-describedby={cn("review-warning review-about", error && "review-error")}
              onChange={(e) => {
                setBody(e.target.value);
                setError(null);
              }}
              className="w-full rounded-lg border border-line-strong bg-panel px-3 py-2 text-base text-ink focus-visible:border-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue/30 focus-visible:outline-none aria-invalid:border-error"
            />
            {message}
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-[13px] text-body">
              <p>
                {t("shownAs", {
                  name: review.shownName ?? t("patient"),
                  month: format.dateTime(new Date(), { month: "long", year: "numeric", ...ist }),
                })}
              </p>
              <p className="tabular-nums">{t("count", { count, max: REVIEW_MAX })}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" className="min-h-11" aria-disabled={pending}>
              {pending ? t("sending") : t("send")}
            </Button>
            {editing && (
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => {
                  setEditing(false);
                  setBody(review.body ?? "");
                  setError(null);
                }}
              >
                {t("cancel")}
              </Button>
            )}
          </div>
          <p className="text-[13px] text-body">
            {t(state === "none" ? "until" : "editUntil", { date: until })}
          </p>
        </form>
      )}

      {state !== "none" && !writing && (
        <>
          {message}
          <div className="flex flex-wrap items-center gap-2">
            {review.canWrite && (
              <Button type="button" className="min-h-11" onClick={() => setEditing(true)}>
                {t("edit")}
              </Button>
            )}
            {state === "approved" && (
              <Button asChild variant="outline" className="min-h-11">
                <Link href={`/doctors/${doctor.reference}#reviews`}>{t("seePage")}</Link>
              </Button>
            )}
            {review.canDelete && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="outline" className="min-h-11">
                    {t("delete")}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogTitle>{t("deleteTitle")}</AlertDialogTitle>
                  <AlertDialogDescription>{t("deleteBody")}</AlertDialogDescription>
                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <AlertDialogCancel>{t("keep")}</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() =>
                        run("deleted", () =>
                          deleteReview({ id, doctorReference: doctor.reference }),
                        )
                      }
                    >
                      {t("delete")}
                    </AlertDialogAction>
                  </div>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
          {review.canWrite && (
            <p className="text-[13px] text-body">{t("editUntil", { date: until })}</p>
          )}
        </>
      )}
    </div>
  );
}

function StateBadge({ state, text }: { state: keyof typeof ICON; text: string }) {
  const Icon = ICON[state];
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold",
        TONE[state],
      )}
    >
      <Icon aria-hidden="true" className="size-4" />
      {text}
    </span>
  );
}
