"use client";

import { useId, useRef, useState } from "react";
import { FileUp } from "lucide-react";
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
          "flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-5 text-center",
          over ? "border-brand-blue bg-tint-blue" : "border-[#cbd5e1] bg-tint-blue-soft",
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
