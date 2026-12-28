"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { formatDateTime } from "@/lib/age";
import { card } from "@/lib/ui";
import { removeClinicCustomTag } from "../actions";
import type { ClinicDetail } from "../data";

type Group = "facilities" | "accessibility";

/**
 * C11 (docs/specs/clinic-c11-tags-and-photos.md §5.5): what patients see about the clinic's facilities. The
 * clinic's own tags show at once; a staff member with partner.clinic.decide can remove one with a reason that
 * the clinic sees. The database checks the permission, the reason and the own-clinic rule.
 */
export function ClinicFacilities({
  clinicId,
  detail,
  canDecide,
  reasonMinChars,
}: {
  clinicId: string;
  detail: Pick<
    ClinicDetail,
    "facilities" | "accessibility" | "customFacilities" | "customAccessibility" | "tagRemovals"
  >;
  canDecide: boolean;
  reasonMinChars: number;
}) {
  const t = useTranslations("clinics.facilities");
  const tErr = useTranslations("clinics.errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const remove = (group: Group, tag: string, reason: string, close: () => void) =>
    start(async () => {
      const r = await removeClinicCustomTag({ clinicId, group, tag, reason });
      if (!r.ok)
        return setError({
          key: `${group}:${tag}`,
          message: t.has(`errors.${r.error}` as never)
            ? t(`errors.${r.error}` as never)
            : tErr(r.error),
        });
      setError(null);
      close();
      router.refresh();
    });
  const groups: { group: Group; fixed: string[]; custom: string[] }[] = [
    { group: "facilities", fixed: detail.facilities, custom: detail.customFacilities },
    { group: "accessibility", fixed: detail.accessibility, custom: detail.customAccessibility },
  ];
  const label = (group: Group, key: string) =>
    t.has(`options.${group}.${key}` as never) ? t(`options.${group}.${key}` as never) : key;

  return (
    <section aria-labelledby="facilities-title" className={`${card} p-4 sm:p-5`}>
      <h2 id="facilities-title" className="text-lg font-bold text-ink">
        {t("title")}
      </h2>
      <p className="mt-1 text-sm text-body">{t("intro")}</p>
      {groups.map(({ group, fixed, custom }) => (
        <div key={group} className="mt-3 md:mt-4">
          <h3 className="text-sm font-semibold text-ink">{t(`groups.${group}`)}</h3>
          {fixed.length === 0 && custom.length === 0 ? (
            <p className="mt-1 text-sm text-body">{t("none")}</p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-2" aria-label={t(`groups.${group}`)}>
              {fixed.map((k) => (
                <li
                  key={k}
                  className="inline-flex min-h-8 items-center rounded-full border border-line bg-page px-3 text-sm text-ink"
                >
                  {label(group, k)}
                </li>
              ))}
              {custom.map((tag) => (
                <li
                  key={`c:${tag}`}
                  className="inline-flex min-h-8 items-center gap-1 rounded-full border border-brand-blue/40 bg-tint-blue-soft pr-1 pl-3 text-sm text-ink"
                >
                  <span>{tag}</span>
                  <span className="sr-only"> ({t("customBadge")})</span>
                  <span aria-hidden="true" className="text-xs text-body">
                    · {t("customBadge")}
                  </span>
                  {canDecide && (
                    <ConfirmDialog
                      trigger={
                        <button
                          type="button"
                          aria-label={t("remove", { tag })}
                          className="ml-1 inline-flex size-11 items-center justify-center rounded-full text-body hover:bg-panel hover:text-error focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                        >
                          <X aria-hidden="true" className="size-4" />
                        </button>
                      }
                      title={t("removeTitle", { tag })}
                      body={t("removeBody")}
                      confirmLabel={t("removeConfirm")}
                      reasonMinChars={reasonMinChars}
                      pending={pending}
                      error={error?.key === `${group}:${tag}` ? error.message : null}
                      onConfirm={(reason, close) => remove(group, tag, reason, close)}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
      {detail.tagRemovals.length > 0 && (
        <div className="mt-3 border-t border-line pt-3 md:mt-4">
          <h3 className="text-sm font-semibold text-ink">{t("removalsTitle")}</h3>
          <ul className="mt-1 space-y-1 text-sm text-body">
            {detail.tagRemovals.map((r, i) => (
              <li key={`${r.removedAt}:${i}`}>
                {t("removal", {
                  tag: r.tag,
                  reason: r.reason,
                  by: r.removedBy ?? t("someone"),
                  when: formatDateTime(r.removedAt),
                })}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
