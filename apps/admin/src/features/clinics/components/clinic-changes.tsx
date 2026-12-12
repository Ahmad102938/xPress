"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, CircleCheck, CircleSlash } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { formatDateTime } from "@/lib/age";
import { card } from "@/lib/ui";
import { decideClinicChange, openClinicLogo, verifyClinicLicence } from "../actions";
import type { ClinicChange } from "../data";

function valueText(kind: ClinicChange["kind"], v: Record<string, string | null>): string {
  if (kind === "name") return v.name ?? "—";
  if (kind === "phone") return v.phone ?? "—";
  if (kind === "logo") return v.file_id ? "image" : "—";
  if (kind === "address")
    return (
      [v.line1, v.line2, v.landmark, v.city, v.state_code, v.pincode].filter(Boolean).join(", ") ||
      "—"
    );
  return [v.number, v.authority, v.expires_on].filter(Boolean).join(" · ") || "—";
}

/** C2b-2: a clinic's change requests: proposed next to current, Approve, or Reject with a reason. */
export function ClinicChanges({
  clinicId,
  changes,
  canDecide,
  reasonMinChars,
}: {
  clinicId: string;
  changes: ClinicChange[];
  canDecide: boolean;
  reasonMinChars: number;
}) {
  const t = useTranslations("clinics.detail");
  const tErr = useTranslations("clinics.errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ key: string; message: string } | null>(null);

  const decide = (
    c: ClinicChange,
    decision: "approve" | "reject",
    reason: string,
    close: () => void,
  ) =>
    start(async () => {
      const result = await decideClinicChange({ clinicId, requestId: c.id, decision, reason });
      if (!result.ok) {
        setError({ key: `${c.id}:${decision}`, message: tErr(result.error) });
        return;
      }
      setError(null);
      close();
      router.refresh();
    });
  const errorFor = (key: string) => (error?.key === key ? error.message : null);

  return (
    <section aria-labelledby="changes-title" className={`${card} p-4 sm:p-5`}>
      <h2 id="changes-title" className="text-lg font-bold text-ink">
        {t("changesTitle")}
      </h2>
      {changes.length === 0 ? (
        <p className="mt-2 text-sm text-body">{t("noChanges")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {changes.map((c) => {
            const kind = t(`kinds.${c.kind}`);
            return (
              <li key={c.id} className="grid gap-2 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-ink">{kind}</p>
                  <span className="rounded-full bg-tint-blue-soft px-2 py-0.5 text-xs font-semibold text-deep-blue">
                    {t(`status.${c.status}`)}
                  </span>
                </div>
                <dl className="grid gap-1 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-body">{t("current")}</dt>
                    <dd className="[overflow-wrap:anywhere] text-ink">
                      {valueText(c.kind, c.current)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-body">{t("proposed")}</dt>
                    <dd className="font-semibold [overflow-wrap:anywhere] text-ink">
                      {valueText(c.kind, c.proposed)}
                    </dd>
                  </div>
                </dl>
                <p className="text-xs text-body">
                  {t("requested", {
                    who: c.requestedBy ?? t("someone"),
                    at: formatDateTime(c.requestedAt),
                  })}
                  {c.decidedAt &&
                    ` · ${t("decided", { who: c.decidedBy ?? t("someone"), at: formatDateTime(c.decidedAt) })}`}
                </p>
                {c.kind === "logo" && c.status === "pending" && <OpenLogo requestId={c.id} />}
                {c.kind === "address" && c.proposed.lat && c.proposed.lng && (
                  <a
                    href={`https://www.google.com/maps?q=${c.proposed.lat},${c.proposed.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
                  >
                    {t("openPin", { lat: c.proposed.lat, lng: c.proposed.lng })}
                  </a>
                )}
                {c.decisionReason && (
                  <p className="text-sm text-ink">{t("reason", { reason: c.decisionReason })}</p>
                )}
                {c.status === "pending" && canDecide && (
                  <div className="flex flex-wrap gap-2">
                    <ConfirmDialog
                      trigger={
                        <Button
                          aria-label={`${t("approve")}: ${kind}`}
                          type="button"
                          className="min-h-11 gap-2"
                        >
                          <CircleCheck aria-hidden="true" className="size-4" />
                          {t("approve")}
                        </Button>
                      }
                      title={t("approveTitle")}
                      body={c.kind === "address" ? t("approveAddressBody") : t("approveBody")}
                      confirmLabel={t("approve")}
                      pending={pending}
                      error={errorFor(`${c.id}:approve`)}
                      onConfirm={(_r, close) => decide(c, "approve", "", close)}
                    />
                    <ConfirmDialog
                      trigger={
                        <Button
                          aria-label={`${t("reject")}: ${kind}`}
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
                      error={errorFor(`${c.id}:reject`)}
                      onConfirm={(reason, close) => decide(c, "reject", reason, close)}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** C2b-2: "Verify licence" (records that HCQ checked the details against the certificate). */
export function VerifyLicenceButton({ clinicId }: { clinicId: string }) {
  const t = useTranslations("clinics.detail");
  const tErr = useTranslations("clinics.errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" className="min-h-11 gap-2">
          <BadgeCheck aria-hidden="true" className="size-4" />
          {t("verify")}
        </Button>
      }
      title={t("verifyTitle")}
      body={t("verifyBody")}
      confirmLabel={t("verify")}
      pending={pending}
      error={error}
      onConfirm={(_r, close) =>
        start(async () => {
          const result = await verifyClinicLicence({ clinicId });
          if (!result.ok) return setError(tErr(result.error));
          setError(null);
          close();
          router.refresh();
        })
      }
    />
  );
}

/** C2b-3c: opens the requested logo (audited) in a new tab through a 60-second link. */
function OpenLogo({ requestId }: { requestId: string }) {
  const t = useTranslations("clinics.detail");
  const tErr = useTranslations("clinics.errors");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await openClinicLogo({ requestId });
            if (!result.ok) return setError(tErr(result.error));
            setError(null);
            window.open(result.url, "_blank", "noopener,noreferrer");
          })
        }
      >
        {t("openLogo")}
      </Button>
      {error && (
        <p role="alert" className="text-sm font-semibold text-error">
          {error}
        </p>
      )}
    </div>
  );
}
