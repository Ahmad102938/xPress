"use client";

import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { createContext, useContext, useId, useState } from "react";
import { cn } from "@acurexpress/ui";
import { FOLD_COOKIE, parseFoldPrefs, writeFoldPref } from "../fold-pref";

/**
 * A dashboard section the partner can fold away (Show / Hide). The server passes the starting state
 * (saved choice or the section's default, see fold-pref.ts) so the page renders folded with no jump;
 * the choice is saved on this device in a cookie. The heading and the button stay visible; the body
 * is `hidden` while folded.
 */
const FoldContext = createContext<{ open: boolean; toggle: () => void; bodyId: string } | null>(
  null,
);

function readCookie(): string | undefined {
  return document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${FOLD_COOKIE}=`))
    ?.slice(FOLD_COOKIE.length + 1);
}

export function Fold({
  id,
  initialOpen,
  className = "contents",
  children,
}: {
  /** Fixed section id, e.g. "setup" (fold-pref.ts rules). */
  id: string;
  initialOpen: boolean;
  /** The wrapper's class: "contents" (no box) by default; "h-full" to fill a stretched grid cell. */
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(initialOpen);
  const bodyId = useId();
  const toggle = () => {
    const next = !open;
    setOpen(next);
    const value = writeFoldPref(parseFoldPrefs(readCookie()), id, next);
    document.cookie = `${FOLD_COOKIE}=${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
  };
  return (
    <FoldContext value={{ open, toggle, bodyId }}>
      <div data-fold={open ? "open" : "closed"} className={className}>
        {children}
      </div>
    </FoldContext>
  );
}

function useFold() {
  const ctx = useContext(FoldContext);
  if (!ctx) throw new Error("Fold parts must be inside <Fold>");
  return ctx;
}

/** The Show / Hide button. `label` names the section for screen readers ("Hide Today"). */
export function FoldButton({ label, className }: { label: string; className?: string }) {
  const t = useTranslations("portal.fold");
  const { open, toggle, bodyId } = useFold();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-expanded={open}
      aria-controls={bodyId}
      aria-label={open ? t("hideNamed", { name: label }) : t("showNamed", { name: label })}
      className={cn(
        "inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-sm font-semibold text-brand-blue hover:bg-tint-blue-soft focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none pointer-fine:min-h-9",
        className,
      )}
    >
      {open ? t("hide") : t("show")}
      <ChevronDown
        aria-hidden="true"
        className={cn(
          "size-4 transition-transform motion-reduce:transition-none",
          open && "rotate-180",
        )}
      />
    </button>
  );
}

/**
 * The part that folds away. It slides (grid rows 1fr <-> 0fr, 200 ms) instead of jumping; reduced
 * motion is handled globally (tokens.css). While folded it is `inert` (not focusable, not read out).
 * Overflow is clipped only while closed or moving, so focus rings show once it is open.
 */
export function FoldBody({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const { open, bodyId } = useFold();
  const [settled, setSettled] = useState(true);
  const [last, setLast] = useState(open);
  if (last !== open) {
    setLast(open);
    setSettled(false);
  }
  return (
    <div
      id={bodyId}
      inert={!open}
      className={className}
      style={{
        display: "grid",
        // One column that may shrink below its content (otherwise a long row pushes the page sideways at 375px).
        gridTemplateColumns: "minmax(0, 1fr)",
        gridTemplateRows: open ? "1fr" : "0fr",
        opacity: open ? 1 : 0,
        transition: "grid-template-rows 200ms ease-out, opacity 200ms ease-out",
      }}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget) setSettled(true);
      }}
    >
      <div style={{ minHeight: 0, minWidth: 0, overflow: open && settled ? "visible" : "hidden" }}>
        {children}
      </div>
    </div>
  );
}

/** Text that reads `subtitle` while open and `summary` while folded (for a header line). */
export function FoldText({ summary, subtitle }: { summary: string; subtitle: string }) {
  const { open } = useFold();
  return <>{open ? subtitle : summary}</>;
}
