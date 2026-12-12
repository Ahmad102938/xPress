"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleSlash, Unlink } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { formatDateTime } from "@/lib/age";
import { textLink } from "@/lib/ui";
import { decideLink, endLinkAsStaff } from "../actions";
import type { AdminLink } from "../data";

/**
 * C4 (docs/specs/clinic-c4-doctor-links.md §8): doctor-clinic links with Approve / Reject (reason) for links
 * both sides accepted, and End (reason) for active links.
 */
export function LinksList({
  links,
  reasonMinChars,
}: {
  links: AdminLink[];
  reasonMinChars: number;
}) {
  const t = useTranslations("links");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const run = (
    key: string,
    action: () => Promise<{ ok: boolean; error?: string }>,
    close: () => void,
  ) =>
    start(async () => {
      const result = await action();
      if (!result.ok) {
        setError({ key, message: t(`errors.${result.error ?? "unavailable"}` as never) });
        return;
      }
      setError(null);
      close();
      router.refresh();
    });
  const errorFor = (key: string) => (error?.key === key ? error.message : null);

  if (links.length === 0) return <p className="p-4 text-sm text-body sm:p-5">{t("empty")}</p>;
  return (
    <ul className="divide-y divide-line">
      {links.map((l) => {
        const pair = `${l.doctor.name} · ${l.clinic.name}`;
        return (
          <li key={l.id} className="grid gap-2 p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold text-ink">
                <Link href={`/doctors/${l.doctor.id}`} className={textLink}>
                  {l.doctor.name}
                </Link>{" "}
                <span className="text-body">{t("at")}</span>{" "}
                <Link href={`/clinics/${l.clinic.id}`} className={textLink}>
                  {l.clinic.name}
                </Link>
              </p>
              <span className="rounded-full bg-tint-blue-soft px-2 py-0.5 text-xs font-semibold text-deep-blue">
                {t(`states.${l.state}`)}
              </span>
              {l.state === "active" && (
                <span className="text-xs font-semibold text-ink">
                  {l.live ? t("live") : t("notLive")}
                </span>
              )}
            </div>
            <p className="text-xs text-body">
              {[l.doctor.reference, l.doctor.speciality, l.clinic.reference]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p className="text-xs text-body">
              {t(`requestedBy.${l.requestedSide}`, {
                who: l.requestedBy ?? t("someone"),
                at: formatDateTime(l.requestedAt),
              })}
              {l.decidedAt &&
                ` · ${t("decided", { who: l.decidedBy ?? t("someone"), at: formatDateTime(l.decidedAt) })}`}
              {l.endedAt &&
                ` · ${t(`endedBy.${(l.endedSide ?? "hcq") as "clinic" | "doctor" | "hcq"}`, { who: l.endedBy ?? t("someone"), at: formatDateTime(l.endedAt) })}`}
            </p>
            {l.decisionReason && (
              <p className="text-sm text-ink">{t("reason", { reason: l.decisionReason })}</p>
            )}
            {l.endReason && (
              <p className="text-sm text-ink">{t("endReason", { reason: l.endReason })}</p>
            )}
            {l.canDecide && l.state === "pending_hcq" && (
              <div className="flex flex-wrap gap-2">
                <ConfirmDialog
                  trigger={
                    <Button
                      aria-label={`${t("approve")}: ${pair}`}
                      type="button"
                      className="min-h-11 gap-2"
                    >
                      <CircleCheck aria-hidden="true" className="size-4" />
                      {t("approve")}
                    </Button>
                  }
                  title={t("approveTitle")}
                  body={t("approveBody")}
                  confirmLabel={t("approve")}
                  pending={pending}
                  error={errorFor(`${l.id}:approve`)}
                  onConfirm={(_r, close) =>
                    run(
                      `${l.id}:approve`,
                      () => decideLink({ id: l.id, decision: "approve", reason: "" }),
                      close,
                    )
                  }
                />
                <ConfirmDialog
                  trigger={
                    <Button
                      aria-label={`${t("reject")}: ${pair}`}
                      type="button"
                      variant="outline"
                      className="min-h-11 gap-2"
                    >
                      <CircleSlash aria-hidden="true" className="size-4" />
                      {t("reject")}
                    </Button>
                  }
                  title={t("rejectTitle")}
                  body={t("rejectBody")}
                  confirmLabel={t("reject")}
                  reasonMinChars={reasonMinChars}
                  pending={pending}
                  error={errorFor(`${l.id}:reject`)}
                  onConfirm={(reason, close) =>
                    run(
                      `${l.id}:reject`,
                      () => decideLink({ id: l.id, decision: "reject", reason }),
                      close,
                    )
                  }
                />
              </div>
            )}
            {l.canDecide && l.state === "active" && (
              <div>
                <ConfirmDialog
                  trigger={
                    <Button
                      aria-label={`${t("end")}: ${pair}`}
                      type="button"
                      variant="outline"
                      className="min-h-11 gap-2"
                    >
                      <Unlink aria-hidden="true" className="size-4" />
                      {t("end")}
                    </Button>
                  }
                  title={t("endTitle")}
                  body={t("endBody")}
                  confirmLabel={t("end")}
                  reasonMinChars={reasonMinChars}
                  pending={pending}
                  error={errorFor(`${l.id}:end`)}
                  onConfirm={(reason, close) =>
                    run(`${l.id}:end`, () => endLinkAsStaff({ id: l.id, reason }), close)
                  }
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
