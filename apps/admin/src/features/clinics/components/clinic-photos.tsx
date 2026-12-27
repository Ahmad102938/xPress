"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, ExternalLink } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { formatDateTime, waitingAge } from "@/lib/age";
import { card } from "@/lib/ui";
import {
  hideClinicPhoto,
  markClinicPhotosReviewed,
  openClinicPhoto,
  unhideClinicPhoto,
} from "../actions";
import type { ClinicPhotoRow, ClinicPhotoState } from "../data";

/** Which staff actions a photo in this state offers (the database refuses the others too). */
export function photoActions(state: ClinicPhotoState): {
  open: boolean;
  hide: boolean;
  hideAndDelete: boolean;
  unhide: boolean;
} {
  const live = state === "new" || state === "reviewed";
  return {
    open: state !== "deleted",
    hide: live,
    hideAndDelete: live || state === "hidden",
    unhide: state === "hidden",
  };
}

const STATE_TONE: Record<ClinicPhotoState, string> = {
  new: "bg-tint-blue text-deep-blue",
  reviewed: "bg-tint-green text-success",
  hidden: "bg-tint-cream text-warning",
  deleting: "bg-tint-cream text-warning",
  removed: "bg-panel text-body",
  deleted: "bg-panel text-body",
};

/**
 * C11 (docs/specs/clinic-c11-tags-and-photos.md §6.6, Q1 b): the clinic's photos, shown to patients as soon as
 * they are added. Staff see no thumbnails: "Open" is audited and gives a 60-second link. Mark reviewed clears
 * the alert; Hide keeps the file (Unhide is possible); Hide and delete also removes the file within a day.
 */
export function ClinicPhotos({
  clinicId,
  photos,
  canDecide,
  reasonMinChars,
}: {
  clinicId: string;
  photos: ClinicPhotoRow[];
  canDecide: boolean;
  reasonMinChars: number;
}) {
  const t = useTranslations("clinics.photos");
  const tErr = useTranslations("clinics.errors");
  const tAge = useTranslations("age");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const message = (key: string) =>
    t.has(`errors.${key}` as never) ? t(`errors.${key}` as never) : tErr(key as never);
  const unreviewed = photos.filter((p) => p.state === "new").map((p) => p.id);
  const run = (
    key: string,
    action: () => Promise<{ ok: boolean; error?: string }>,
    close?: () => void,
  ) =>
    start(async () => {
      const r = await action();
      if (!r.ok) return setError({ key, message: message(r.error ?? "unavailable") });
      setError(null);
      close?.();
      router.refresh();
    });
  const open = (id: string) =>
    start(async () => {
      const r = await openClinicPhoto({ photoId: id });
      if (!r.ok) return setError({ key: `open:${id}`, message: message(r.error) });
      setError(null);
      window.open(r.url, "_blank", "noopener,noreferrer");
    });
  const live = photos.filter((p) => p.state !== "removed" && p.state !== "deleted").length;

  return (
    <section
      id="clinic-photos"
      aria-labelledby="photos-title"
      className={`${card} scroll-mt-24 p-4 sm:p-5`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="photos-title" className="text-lg font-bold text-ink">
            {t("title")}
          </h2>
          <p className="mt-1 text-sm text-body">{t("intro", { count: live })}</p>
        </div>
        {canDecide && unreviewed.length > 0 && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={pending}
            onClick={() =>
              run("reviewed", () => markClinicPhotosReviewed({ clinicId, photoIds: unreviewed }))
            }
          >
            <CheckCheck aria-hidden="true" className="size-4" />
            {t("markReviewed", { count: unreviewed.length })}
          </Button>
        )}
      </div>
      {error?.key === "reviewed" && (
        <p role="alert" className="mt-2 text-sm font-semibold text-error">
          {error.message}
        </p>
      )}
      {photos.length === 0 ? (
        <p className="mt-3 text-sm text-body">{t("none")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {photos.map((p) => {
            const can = photoActions(p.state);
            const age = waitingAge(p.createdAt);
            return (
              <li key={p.id} className="grid gap-2 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-ink">{t("photo", { n: p.position })}</span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-xs font-semibold",
                      STATE_TONE[p.state],
                    )}
                  >
                    {t(`states.${p.state}`)}
                  </span>
                </div>
                <p className="text-sm text-body">
                  {t("added", {
                    by: p.uploadedBy ?? t("someone"),
                    when: formatDateTime(p.createdAt),
                  })}
                  {p.state === "new" && age
                    ? ` · ${t("waiting", { age: tAge(age.unit, { count: age.count }) })}`
                    : ""}
                </p>
                {p.hiddenReason && (
                  <p className="text-sm text-ink">
                    {t("hiddenReason", { reason: p.hiddenReason })}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {can.open && (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      disabled={pending}
                      aria-label={t("openPhoto", { n: p.position })}
                      onClick={() => open(p.id)}
                    >
                      <ExternalLink aria-hidden="true" className="size-4" />
                      {t("open")}
                    </Button>
                  )}
                  {canDecide && can.hide && (
                    <ConfirmDialog
                      trigger={
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          aria-label={t("hidePhoto", { n: p.position })}
                        >
                          {t("hide")}
                        </Button>
                      }
                      title={t("hideTitle", { n: p.position })}
                      body={t("hideBody")}
                      confirmLabel={t("hide")}
                      reasonMinChars={reasonMinChars}
                      pending={pending}
                      error={error?.key === `hide:${p.id}` ? error.message : null}
                      onConfirm={(reason, close) =>
                        run(
                          `hide:${p.id}`,
                          () =>
                            hideClinicPhoto({
                              clinicId,
                              photoId: p.id,
                              reason,
                              deleteBytes: false,
                            }),
                          close,
                        )
                      }
                    />
                  )}
                  {canDecide && can.hideAndDelete && (
                    <ConfirmDialog
                      trigger={
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11 text-error"
                          aria-label={t("deletePhoto", { n: p.position })}
                        >
                          {t("hideAndDelete")}
                        </Button>
                      }
                      title={t("deleteTitle", { n: p.position })}
                      body={t("deleteBody")}
                      confirmLabel={t("hideAndDelete")}
                      reasonMinChars={reasonMinChars}
                      pending={pending}
                      error={error?.key === `delete:${p.id}` ? error.message : null}
                      onConfirm={(reason, close) =>
                        run(
                          `delete:${p.id}`,
                          () =>
                            hideClinicPhoto({ clinicId, photoId: p.id, reason, deleteBytes: true }),
                          close,
                        )
                      }
                    />
                  )}
                  {canDecide && can.unhide && (
                    <ConfirmDialog
                      trigger={
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          aria-label={t("unhidePhoto", { n: p.position })}
                        >
                          {t("unhide")}
                        </Button>
                      }
                      title={t("unhideTitle", { n: p.position })}
                      body={t("unhideBody")}
                      confirmLabel={t("unhide")}
                      pending={pending}
                      error={error?.key === `unhide:${p.id}` ? error.message : null}
                      onConfirm={(_reason, close) =>
                        run(
                          `unhide:${p.id}`,
                          () => unhideClinicPhoto({ clinicId, photoId: p.id }),
                          close,
                        )
                      }
                    />
                  )}
                </div>
                {error?.key === `open:${p.id}` && (
                  <p role="alert" className="text-sm font-semibold text-error">
                    {error.message}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
