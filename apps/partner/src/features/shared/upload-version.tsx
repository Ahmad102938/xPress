"use client";

import { useId } from "react";
import { FileUp } from "lucide-react";
import { useNotConnected } from "@/features/portal-shell/not-connected";

/** "Upload new version": opens the file chooser; choosing a file only shows the not-connected toast. */
export function UploadVersionButton({ label }: { label: string }) {
  const notConnected = useNotConnected();
  const id = useId();
  return (
    <span>
      <input
        id={id}
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        className="peer sr-only"
        onChange={(e) => {
          if (e.target.files?.length) notConnected();
          e.target.value = "";
        }}
      />
      <label
        htmlFor={id}
        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-tint-blue px-3 text-sm font-semibold whitespace-nowrap text-deep-blue peer-focus-visible:ring-2 peer-focus-visible:ring-brand-blue hover:bg-[#dbe7ff]"
      >
        <FileUp aria-hidden="true" className="size-4" />
        {label}
      </label>
    </span>
  );
}
