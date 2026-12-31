"use client";

import { useEffect, useRef, useState } from "react";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { useOptionalAuth } from "@/features/auth/components/auth-provider";
import { isDoctorSaved, saveDoctor, unsaveDoctor, type SaveError } from "./actions";
import { forgetSave, rememberSave, takeSave } from "./save-intent";

/**
 * DP4 §5: save a doctor to come back to. Signed out: the sign-in panel opens and the save is completed once they are
 * signed in. "Saved" is said only after the server confirmed it.
 */
export function SaveDoctorButton({ reference, name }: { reference: string; name: string }) {
  const t = useTranslations("directory.doctor");
  const auth = useOptionalAuth();
  const state = auth?.session?.state;
  const panelOpen = auth?.isOpen ?? false;
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState<"savedDone" | "unsaved" | SaveError | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const asked = useRef(false);

  const change = async (next: boolean) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const r = await (next ? saveDoctor(reference) : unsaveDoctor(reference));
      if (r.ok) {
        setSaved(next);
        setMessage(next ? "savedDone" : "unsaved");
      } else setMessage(r.error);
    } catch {
      setMessage("unavailable"); // the request never arrived (offline)
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const latest = useRef(change);
  useEffect(() => {
    latest.current = change;
  });

  useEffect(() => {
    let gone = false;
    if (state === "signed_in") {
      asked.current = false;
      if (takeSave(reference)) void latest.current(true);
      else
        void isDoctorSaved(reference).then(
          (value) => {
            if (!gone && value !== null && !sending.current) setSaved(value);
          },
          () => undefined, // Not known: the button still saves.
        );
    } else if (state === "signed_out" && !asked.current) {
      // The page loaded with nobody signed in: an earlier sign-in was given up, so its save must not reach someone else.
      forgetSave();
    }
    return () => {
      gone = true;
    };
  }, [state, reference]);

  // The panel was closed without signing in: forget the save.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !panelOpen && asked.current && state !== "signed_in") {
      asked.current = false;
      forgetSave();
    }
    wasOpen.current = panelOpen;
  }, [panelOpen, state]);

  const press = () => {
    if (state === "signed_in" || !auth) return void change(!saved);
    setMessage(null);
    asked.current = true;
    rememberSave(reference);
    auth.openPanel({
      step: state === "needs_finish" ? "finish" : state === "step_up" ? "step_up" : "start",
    });
  };
  const on = saved && state === "signed_in";
  const Icon = on ? BookmarkCheck : Bookmark;
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={press}
        aria-label={on ? `${t("saved")}: ${name}` : `${t("save")}: ${name}`}
        aria-busy={busy || undefined}
        className={cn(
          "inline-flex size-11 cursor-pointer items-center justify-center rounded-lg border bg-panel hover:border-brand-blue hover:text-brand-blue",
          on ? "border-brand-blue text-brand-blue" : "border-line text-ink",
        )}
      >
        <Icon aria-hidden="true" className={cn("size-5", on && "fill-tint-blue")} />
      </button>
      <p
        role="status"
        className="absolute top-full right-0 z-10 mt-1 w-max max-w-56 rounded-md bg-ink px-2 py-1 text-[13px] leading-4 text-white empty:hidden"
      >
        {message &&
          (message === "savedDone" || message === "unsaved"
            ? t(message)
            : t(`saveErrors.${message}`))}
      </p>
    </div>
  );
}
