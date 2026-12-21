"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { card, field, fieldLabel } from "@/lib/ui";
import { proposeClinicOwner, withdrawClinicOwner } from "../actions";
import type { ClinicDetail } from "../data";

/** C10b (docs/specs/clinic-c10b-ownership-transfer.md §8): propose or withdraw an ownership transfer. */
export function ClinicOwnership({
  clinicId,
  transfer,
  candidates,
  canDecide,
  reasonMinChars,
}: {
  clinicId: string;
  transfer: ClinicDetail["ownerTransfer"];
  candidates: ClinicDetail["transferCandidates"];
  canDecide: boolean;
  reasonMinChars: number;
}) {
  const t = useTranslations("clinics.ownership");
  const tErr = useTranslations("clinics.errors");
  const router = useRouter();
  const id = useId();
  const [pending, start] = useTransition();
  const [userId, setUserId] = useState(candidates[0]?.userId ?? "");
  const [stays, setStays] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const done = (
    r: { ok: true } | { ok: false; error: Parameters<typeof tErr>[0] },
    close: () => void,
  ) => {
    if (!r.ok) return setError(tErr(r.error));
    setError(null);
    close();
    router.refresh();
  };
  return (
    <section aria-labelledby={`${id}-title`} className={`${card} p-4 sm:p-5`}>
      <h2 id={`${id}-title`} className="text-lg font-bold text-ink">
        {t("title")}
      </h2>
      {transfer ? (
        <>
          <p className="mt-2 text-sm text-ink">
            {t("open", {
              name: transfer.toName ?? "",
              date: transfer.expiresAt.slice(0, 10),
              stays: transfer.oldOwnerStays ? t("staysYes") : t("staysNo"),
            })}
          </p>
          {canDecide && (
            <div className="mt-3">
              <ConfirmDialog
                trigger={
                  <Button type="button" variant="outline" className="min-h-11">
                    {t("withdraw")}
                  </Button>
                }
                title={t("withdrawTitle")}
                body={t("withdrawBody")}
                confirmLabel={t("withdraw")}
                reasonMinChars={reasonMinChars}
                pending={pending}
                error={error}
                onConfirm={(reason, close) =>
                  start(async () =>
                    done(
                      await withdrawClinicOwner({ clinicId, transferId: transfer.id, reason }),
                      close,
                    ),
                  )
                }
              />
            </div>
          )}
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-body">{t("intro")}</p>
          {canDecide &&
            (candidates.length === 0 ? (
              <p className="mt-2 text-sm text-ink">{t("noCandidates")}</p>
            ) : (
              <div className="mt-3 grid gap-3">
                <label className={fieldLabel}>
                  {t("person")}
                  <select
                    className={field}
                    value={userId}
                    onChange={(e) => setUserId(e.target.value)}
                  >
                    {candidates.map((c) => (
                      <option key={c.userId} value={c.userId}>
                        {c.name ?? c.userId.slice(0, 8)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
                  <input
                    type="checkbox"
                    className="size-5"
                    checked={stays}
                    onChange={(e) => setStays(e.target.checked)}
                  />
                  {t("stays")}
                </label>
                <div>
                  <ConfirmDialog
                    trigger={
                      <Button type="button" className="min-h-11">
                        {t("propose")}
                      </Button>
                    }
                    title={t("proposeTitle")}
                    body={t("proposeBody")}
                    confirmLabel={t("propose")}
                    reasonMinChars={reasonMinChars}
                    pending={pending}
                    error={error}
                    onConfirm={(reason, close) =>
                      start(async () =>
                        done(
                          await proposeClinicOwner({
                            clinicId,
                            userId,
                            oldOwnerStays: stays,
                            reason,
                          }),
                          close,
                        ),
                      )
                    }
                  />
                </div>
              </div>
            ))}
        </>
      )}
    </section>
  );
}
