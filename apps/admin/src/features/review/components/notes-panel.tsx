"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import { formatDateTime } from "@/lib/age";
import { card } from "@/lib/ui";
import { addNote } from "../actions";
import { LIMITS } from "../errors";
import type { ApplicationDetail } from "../schema";

/** Internal notes (spec §8.8): staff only, append-only. No form on your own application (O5). */
export function NotesPanel({
  applicationId,
  notes,
  total,
  canAdd,
}: {
  applicationId: string;
  notes: ApplicationDetail["notes"];
  total: number;
  canAdd: boolean;
}) {
  const t = useTranslations("review.notes");
  const tErr = useTranslations("review.errors");
  const router = useRouter();
  const id = useId();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const trimmed = body.trim();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (trimmed.length < 1 || trimmed.length > LIMITS.internalNote) {
      setError(tErr("invalid_input"));
      return;
    }
    start(async () => {
      setError(null);
      const result = await addNote({ applicationId, body: trimmed });
      if (!result.ok) {
        setError(tErr(result.error));
        return;
      }
      setBody("");
      setMessage(t("added"));
      router.refresh();
    });
  };

  return (
    <section aria-labelledby={`${id}-title`} className={cn(card, "p-5 sm:p-6")}>
      <h2 id={`${id}-title`} className="inline-flex items-center gap-2 text-lg font-bold">
        <Lock aria-hidden="true" className="size-4 text-body" />
        {t("title")}
      </h2>
      <p className="text-sm text-body">{t("subtitle")}</p>
      {canAdd && (
        <form onSubmit={submit} noValidate className="mt-4">
          <label htmlFor={`${id}-body`} className="block text-sm font-semibold text-ink">
            {t("label")}
          </label>
          <textarea
            id={`${id}-body`}
            rows={3}
            maxLength={LIMITS.internalNote}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              if (error) setError(null);
            }}
            aria-describedby={`${id}-hint`}
            aria-invalid={error ? true : undefined}
            className="mt-1.5 w-full rounded-lg border border-input bg-panel p-2 focus-visible:border-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue/30 focus-visible:outline-none"
          />
          <p id={`${id}-hint`} className="mt-1 text-sm text-body">
            {t("hint")}
          </p>
          {error && (
            <p role="alert" className="mt-2 text-sm text-error">
              {error}
            </p>
          )}
          {message && (
            <p role="status" className="mt-2 text-sm text-green-ink">
              {message}
            </p>
          )}
          <Button type="submit" className="mt-3 min-h-11" disabled={pending} aria-busy={pending}>
            {pending ? t("adding") : t("add")}
          </Button>
        </form>
      )}
      {notes.length === 0 ? (
        <p className="mt-4 text-sm text-body">{t("empty")}</p>
      ) : (
        <ol className="mt-4 space-y-3">
          {notes.map((note) => (
            <li key={note.id} className="rounded-lg border border-line p-3">
              <p className="text-sm whitespace-pre-line text-ink">{note.body}</p>
              <p className="mt-1 text-xs text-body">
                {t("byline", {
                  name: note.author_name ?? t("unknownAuthor"),
                  date: formatDateTime(note.created_at),
                })}
                {note.decision_id ? ` · ${t("withDecision")}` : ""}
              </p>
            </li>
          ))}
        </ol>
      )}
      {total > notes.length && <p className="mt-3 text-xs text-body">{t("more", { total })}</p>}
    </section>
  );
}
