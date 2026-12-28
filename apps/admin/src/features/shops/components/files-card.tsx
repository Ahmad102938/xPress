"use client";

import { useState, useTransition } from "react";
import { Download, FileText, ImageIcon, ShieldOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn, InlineAlert } from "@acurexpress/ui";
import { formatDateTime } from "@/lib/age";
import { card } from "@/lib/ui";
import { openShopFile } from "../actions";
import type { ShopFile } from "../schema";

/**
 * Shop files (docs/specs/shop-partner-p1.md §13.2, D4): download only, each open audited and type-checked
 * on the server, as A2 documents. Logos are judged from the download.
 */
export function FilesCard({ files }: { files: ShopFile[] }) {
  const t = useTranslations("shops.detail");
  const tErr = useTranslations("shops.errors");
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [, start] = useTransition();

  const download = (file: ShopFile) =>
    start(async () => {
      setBusy(file.id);
      setErrors((current) => ({ ...current, [file.id]: "" }));
      const result = await openShopFile({ fileId: file.id });
      setBusy(null);
      if (result.ok) {
        window.location.assign(result.url);
        return;
      }
      setErrors((current) => ({ ...current, [file.id]: tErr(result.error) }));
    });

  return (
    <section
      id="files"
      aria-labelledby="files-title"
      className={cn(card, "scroll-mt-24 p-4 sm:p-6")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="files-title" className="text-lg font-bold">
          {t("filesTitle")}
        </h2>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-tint-cream px-2.5 py-0.5 text-xs font-semibold text-warning">
          <ShieldOff aria-hidden="true" className="size-3.5" />
          {t("notScanned")}
        </span>
      </div>
      {files.length === 0 ? (
        <p className="mt-3 text-body">{t("noFiles")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line md:mt-4">
          {files.map((file) => {
            const Icon = file.purpose === "logo" ? ImageIcon : FileText;
            const label = t(`purpose.${file.purpose}`);
            return (
              <li key={file.id} className="flex flex-wrap items-center gap-3 py-3">
                <span
                  aria-hidden="true"
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
                >
                  <Icon className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink">{label}</p>
                  <p className="text-sm text-body">
                    {file.carried_over ? t("carriedOver") : formatDateTime(file.uploaded_at)}
                    {file.size_bytes
                      ? ` · ${t("size", { kb: Math.max(1, Math.round(file.size_bytes / 1024)) })}`
                      : ""}
                  </p>
                  {errors[file.id] && <InlineAlert className="mt-1">{errors[file.id]}</InlineAlert>}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 gap-2"
                  disabled={busy !== null}
                  aria-busy={busy === file.id}
                  aria-label={`${t("download")}: ${label}`}
                  onClick={() => download(file)}
                >
                  <Download aria-hidden="true" className="size-4" />
                  {busy === file.id ? t("downloading") : t("download")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
