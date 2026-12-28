"use client";

import { useId, useRef, useState } from "react";
import { FileText, FileUp, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { useNotConnected } from "../not-connected";

/**
 * File picker, UI only: shows the chosen file's name and size; never reads or uploads it. "Upload"
 * calls notConnected(). Drag and drop works on desktop; the button works everywhere.
 */
export function FilePickerDrop({
  label,
  hint,
  accept = "application/pdf,image/jpeg,image/png",
}: {
  label: string;
  hint?: string;
  accept?: string;
}) {
  const t = useTranslations("portal.ui");
  const notConnected = useNotConnected();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [over, setOver] = useState(false);
  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (f) setFile({ name: f.name, size: f.size });
        }}
        className={cn(
          "flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-4 text-center md:p-5",
          over ? "border-brand-blue bg-tint-blue" : "border-input bg-tint-blue-soft",
        )}
      >
        <FileUp aria-hidden="true" className="size-7 text-brand-blue" />
        <p className="font-semibold text-ink">{label}</p>
        {hint && (
          <p id={`${id}-hint`} className="text-sm text-body">
            {hint}
          </p>
        )}
        <input
          ref={input}
          id={id}
          type="file"
          accept={accept}
          className="sr-only"
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(e) => {
            const f = e.target.files?.[0];
            setFile(f ? { name: f.name, size: f.size } : null);
          }}
        />
        <label
          htmlFor={id}
          className="inline-flex min-h-11 cursor-pointer items-center rounded-xl bg-panel px-4 font-semibold text-brand-blue ring-1 ring-line focus-within:ring-2 hover:bg-tint-blue"
        >
          {t("chooseFile")}
        </label>
      </div>
      {file && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel p-3 text-sm">
          <span className="min-w-0 break-all text-ink">
            {file.name}{" "}
            <span className="text-body">({Math.max(1, Math.round(file.size / 1024))} KB)</span>
          </span>
          <button
            type="button"
            onClick={notConnected}
            className="inline-flex min-h-11 items-center rounded-xl bg-brand-blue px-4 font-semibold text-white hover:bg-deep-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            {t("upload")}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * UI-R1 (docs/specs/partner-ui-r1-doctor-profile.md §8): a controlled drop area for a real upload. The caller
 * keeps the chosen file and uploads it with its own flow; this only picks it (button, or drag and drop on
 * desktop), shows its name and size, and offers Remove. `id`, `describedBy` and `invalid` come from `Field`, so
 * the field's label names the button and its hint and error describe it.
 */
export function FileDrop({
  id,
  file,
  onChange,
  accept,
  describedBy,
  invalid,
}: {
  id: string;
  file: File | null;
  onChange: (file: File | null) => void;
  accept: string;
  describedBy?: string;
  invalid?: boolean;
}) {
  const t = useTranslations("portal.ui.drop");
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  if (file) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-line bg-panel p-3 text-sm">
        <FileText aria-hidden="true" className="size-5 shrink-0 text-brand-blue" />
        <p className="min-w-0 flex-1">
          <span className="sr-only">{t("chosen")}: </span>
          <span className="block font-semibold [overflow-wrap:anywhere] text-ink">{file.name}</span>
          <span className="text-xs text-body">
            {Math.max(1, Math.round(file.size / 1024)).toLocaleString("en-IN")} KB
          </span>
        </p>
        <button
          type="button"
          aria-label={t("remove", { name: file.name })}
          onClick={() => {
            onChange(null);
            // The picker returns, so put focus back on it.
            requestAnimationFrame(() => document.getElementById(id)?.focus());
          }}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-body hover:bg-page hover:text-ink focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
        >
          <X aria-hidden="true" className="size-5" />
        </button>
      </div>
    );
  }
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const dropped = e.dataTransfer.files[0];
        if (dropped) onChange(dropped);
      }}
      className={cn(
        "flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 rounded-xl border-2 border-dashed px-4 py-3.5 text-center text-sm md:py-5",
        invalid
          ? "border-error bg-danger-bg-soft"
          : over
            ? "border-brand-blue bg-tint-blue"
            : "border-brand-line bg-tint-blue-soft",
      )}
    >
      <FileUp aria-hidden="true" className="size-5 text-brand-blue" />
      <span className="text-body">{t("prompt")}</span>
      <input
        ref={input}
        id={id}
        type="file"
        accept={accept}
        className="peer sr-only"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        aria-required="true"
        onChange={(e) => onChange(e.target.files?.[0] ?? null)}
      />
      <label
        htmlFor={id}
        className="inline-flex min-h-11 cursor-pointer items-center rounded-lg px-1 font-semibold text-brand-blue underline underline-offset-4 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-blue"
      >
        {t("choose")}
      </label>
    </div>
  );
}
