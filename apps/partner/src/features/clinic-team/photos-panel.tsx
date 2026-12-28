"use client";

import { useId, useState } from "react";
import { ArrowLeft, ArrowRight, EyeOff, ImagePlus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  CLINIC_PHOTO_MAX,
  CLINIC_PHOTO_MAX_BYTES,
  CLINIC_PHOTO_SOURCE_MAX_BYTES,
} from "@acurexpress/core";
import { createClient } from "@acurexpress/db/client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  useFeedback,
} from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { prepareFile } from "@/features/documents/prepare-file";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { Field } from "@/features/portal-shell/ui/fields";
import { FileDrop } from "@/features/portal-shell/ui/file-picker";
import type { ShopActionResult } from "@/features/shop/result";
import type { ClinicPhoto } from "./data";
import {
  finishClinicPhoto,
  moveClinicPhoto,
  removeClinicPhoto,
  startClinicPhoto,
} from "./photo-actions";

/**
 * C11 (docs/specs/clinic-c11-tags-and-photos.md §6.4): the clinic's gallery. Up to 8 photos, shown to patients at
 * once on the clinic page; HCQ may hide one (the clinic sees the reason, never the image). Moving and removing
 * go through the database; nothing here decides limits or access.
 */
export function ClinicPhotosPanel({
  workspaceId,
  clinicName,
  photos,
}: {
  workspaceId: string;
  clinicName: string;
  photos: ClinicPhoto[];
}) {
  const t = useTranslations("portal.clinicPhotos");
  const tErr = useTranslations("portal.shop.errors");
  const router = useRouter();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const full = photos.length >= CLINIC_PHOTO_MAX;
  const fail = (error: string) =>
    toast({
      variant: "error",
      title: tErr("title"),
      description: tErr.has(error as never) ? tErr(error as never) : tErr("unavailable"),
    });
  const run = async (key: string, action: () => Promise<ShopActionResult>): Promise<boolean> => {
    if (busy) return false;
    setBusy(key);
    try {
      const result = await action();
      if (!result.ok) {
        fail(result.error);
        return false;
      }
      router.refresh();
      return true;
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      id="clinic-photos"
      aria-labelledby="clinic-photos-title"
      className="panel scroll-mt-24 bg-panel p-4 md:p-5 xl:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <h2 id="clinic-photos-title" className="text-lg font-semibold text-ink">
            {t("title")}
          </h2>
          <p className="text-sm text-body">{t("intro")}</p>
        </div>
        <div className="flex items-center gap-3">
          <p className="text-sm font-semibold text-ink" aria-live="polite">
            {t("count", { count: photos.length, max: CLINIC_PHOTO_MAX })}
          </p>
          <AddPhotoDialog
            workspaceId={workspaceId}
            disabled={full}
            onAdded={() => router.refresh()}
          />
        </div>
      </div>
      {full && <p className="mt-2 text-sm text-body">{t("fullHint")}</p>}
      {photos.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-line bg-page px-4 py-4 text-center text-sm text-body md:mt-4 md:py-6">
          {t("empty")}
        </p>
      ) : (
        <ol className="mt-3 grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 md:mt-4 lg:grid-cols-4">
          {photos.map((p, i) => {
            const n = i + 1;
            return (
              <li
                key={p.id}
                className="grid content-start gap-2 rounded-xl border border-line bg-page p-2"
              >
                {p.hidden || !p.available ? (
                  <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 rounded-lg bg-panel px-3 text-center ring-1 ring-line">
                    <EyeOff aria-hidden="true" className="size-5 text-body" />
                    <p className="text-sm font-semibold text-ink">
                      {p.hidden ? t("hiddenTitle") : t("unavailableTitle")}
                    </p>
                    {p.hidden && p.hiddenReason && (
                      <p className="text-xs break-words text-body">
                        {t("hiddenReason", { reason: p.hiddenReason })}
                      </p>
                    )}
                  </div>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- same-origin byte route, private cache
                  <img
                    src={`/api/photo/clinic/${workspaceId}/${p.id}`}
                    alt={t("alt", { n, name: clinicName })}
                    loading="lazy"
                    className="aspect-[4/3] w-full rounded-lg bg-panel object-cover ring-1 ring-line"
                  />
                )}
                <div className="flex items-center justify-between gap-1">
                  <span className="px-1 text-xs font-medium text-body">{t("position", { n })}</span>
                  <div className="flex items-center gap-1">
                    {!p.hidden && (
                      <>
                        <IconButton
                          label={t("moveEarlier", { n })}
                          disabled={i === 0 || busy !== null}
                          onClick={() =>
                            run(`move-${p.id}`, () =>
                              moveClinicPhoto({ workspaceId, photoId: p.id, direction: "earlier" }),
                            )
                          }
                        >
                          <ArrowLeft aria-hidden="true" className="size-4" />
                        </IconButton>
                        <IconButton
                          label={t("moveLater", { n })}
                          disabled={i === photos.length - 1 || busy !== null}
                          onClick={() =>
                            run(`move-${p.id}`, () =>
                              moveClinicPhoto({ workspaceId, photoId: p.id, direction: "later" }),
                            )
                          }
                        >
                          <ArrowRight aria-hidden="true" className="size-4" />
                        </IconButton>
                      </>
                    )}
                    <ConfirmDialog
                      trigger={
                        <button
                          type="button"
                          aria-label={t("remove", { n })}
                          disabled={busy !== null}
                          className="inline-flex size-11 items-center justify-center rounded-lg text-error hover:bg-panel focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none disabled:opacity-50"
                        >
                          <Trash2 aria-hidden="true" className="size-4" />
                        </button>
                      }
                      title={t("removeTitle", { n })}
                      description={t("removeText")}
                      confirmLabel={t("removeConfirm")}
                      onConfirm={() =>
                        run(`remove-${p.id}`, () =>
                          removeClinicPhoto({ workspaceId, photoId: p.id }),
                        )
                      }
                    />
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function IconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex size-11 items-center justify-center rounded-lg text-ink hover:bg-panel focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none disabled:opacity-40"
    >
      {children}
    </button>
  );
}

/** Choose a photo, confirm the content rule, then: shrink in the browser, upload, server check, visible. */
function AddPhotoDialog({
  workspaceId,
  disabled,
  onAdded,
}: {
  workspaceId: string;
  disabled: boolean;
  onAdded: () => void;
}) {
  const t = useTranslations("portal.clinicPhotos");
  const tErr = useTranslations("portal.shop.errors");
  const tUi = useTranslations("portal.ui");
  const { toast } = useFeedback();
  const confirmId = useId();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState(false);
  const message = (key: string) =>
    tErr.has(key as never) ? tErr(key as never) : tErr("unavailable");
  const reset = () => {
    setFile(null);
    setConfirmed(false);
    setFileError(null);
    setConfirmError(false);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const noFile = !file;
    setFileError(noFile ? t("fileRequired") : null);
    setConfirmError(!confirmed);
    if (!file || !confirmed) return;
    if (file.size > CLINIC_PHOTO_SOURCE_MAX_BYTES) return setFileError(t("fileTooLarge"));
    setBusy(true);
    try {
      const prepared = await prepareFile(file, ["image/jpeg", "image/png"], "photo");
      if (!prepared.ok || prepared.mime !== "image/jpeg" || prepared.size > CLINIC_PHOTO_MAX_BYTES)
        return setFileError(t("fileInvalid"));
      const started = await startClinicPhoto({ workspaceId, size: prepared.size, confirmed: true });
      if (!started.ok) return setFileError(message(started.error));
      const { error: uploadError } = await createClient()
        .storage.from("partner-documents")
        .uploadToSignedUrl(started.path, started.token, prepared.file, {
          contentType: "image/jpeg",
          upsert: false,
        });
      if (uploadError) return setFileError(message("upload_missing"));
      const finished = await finishClinicPhoto({ workspaceId, fileId: started.fileId });
      if (!finished.ok)
        return setFileError(
          finished.error === "invalid_file" ? t("fileInvalid") : message(finished.error),
        );
      toast({ variant: "success", title: t("added") });
      reset();
      setOpen(false);
      onAdded();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <button type="button" className={buttonClass.primary} disabled={disabled}>
          <ImagePlus aria-hidden="true" className="size-4" />
          {t("add")}
        </button>
      </DialogTrigger>
      <DialogContent
        closeLabel={tUi("close")}
        className="max-h-[90dvh] max-w-[520px] gap-4 overflow-y-auto p-4 sm:p-6"
      >
        <div className="grid gap-1 pr-10">
          <DialogTitle>{t("dialogTitle")}</DialogTitle>
          <DialogDescription>{t("dialogIntro")}</DialogDescription>
        </div>
        <form noValidate onSubmit={submit} className="grid gap-4">
          <Field label={t("file")} required hint={t("fileHint")} error={fileError}>
            {({ id, describedBy, invalid }) => (
              <FileDrop
                id={id}
                file={file}
                onChange={(next) => {
                  setFile(next);
                  setFileError(null);
                }}
                accept="image/jpeg,image/png"
                describedBy={describedBy}
                invalid={invalid}
              />
            )}
          </Field>
          <div className="grid gap-1">
            <label
              htmlFor={confirmId}
              className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-line bg-page p-3 text-sm text-ink"
            >
              <input
                id={confirmId}
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 accent-brand-blue"
                checked={confirmed}
                aria-invalid={confirmError || undefined}
                aria-describedby={confirmError ? `${confirmId}-error` : undefined}
                onChange={(e) => {
                  setConfirmed(e.target.checked);
                  setConfirmError(false);
                }}
              />
              <span>{t("confirm")}</span>
            </label>
            {confirmError && (
              <p id={`${confirmId}-error`} className="text-sm font-medium text-error">
                {t("confirmRequired")}
              </p>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-line pt-3 sm:flex-row sm:justify-end md:pt-4">
            <button
              type="button"
              className={buttonClass.outline}
              disabled={busy}
              onClick={() => {
                setOpen(false);
                reset();
              }}
            >
              {t("cancel")}
            </button>
            <button
              type="submit"
              className={buttonClass.primary}
              disabled={busy}
              aria-busy={busy || undefined}
            >
              {busy ? t("uploading") : t("upload")}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
