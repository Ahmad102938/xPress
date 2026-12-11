"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, Download, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, InlineAlert } from "@acurexpress/ui";
import { openDocument } from "@/features/review/actions";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { decideLicence, openShopFile } from "../actions";
import { formatDay } from "../format";
import type { ShopLicence } from "../schema";

/**
 * P3 licence controls on the shop page (docs/specs/partner-p3-document-verification.md §3.5, §6):
 * open the licence file (the current renewal, else the carried-over application document), and,
 * for staff who may decide, Verify or Reject with a reason written for the partner. The database
 * checks permission, own shop, suspension, the file and the hourly cap.
 */
export function LicenceActions({
  shopId,
  licence,
  canDecide,
  reasonMinChars,
}: {
  shopId: string;
  licence: ShopLicence;
  canDecide: boolean;
  reasonMinChars: number;
}) {
  const t = useTranslations("shops.licence");
  const tKind = useTranslations("shops.detail.licenceKind");
  const tErr = useTranslations("shops.errors");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const kind = tKind(licence.kind);
  const fileId = licence.file_id ?? null;
  // Verified and not sent back for renewal: say so, and offer no second Verify (Reject stays available).
  const verifiedOn = !licence.needs_update ? formatDay(licence.last_verified_on) : "";
  const documentId = licence.document_id ?? null;

  const open = () =>
    start(async () => {
      setError(null);
      const result = fileId
        ? await openShopFile({ fileId })
        : documentId
          ? await openDocument({ documentId })
          : null;
      if (!result) return;
      if (result.ok) {
        window.location.assign(result.url);
        return;
      }
      setError(tErr.has(result.error as never) ? tErr(result.error as never) : tErr("unavailable"));
    });

  const decide = (decision: "verify" | "reject", reason: string, close: () => void) =>
    start(async () => {
      setError(null);
      setMessage(null);
      const result = await decideLicence({ shopId, kind: licence.kind, decision, reason });
      if (!result.ok) {
        setError(tErr(result.error));
        return;
      }
      close();
      setMessage(decision === "verify" ? t("verifiedDone", { kind }) : t("rejectedDone", { kind }));
      router.refresh();
    });

  return (
    <div className="mt-3">
      {verifiedOn && (
        <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-green-ink">
          <CircleCheck aria-hidden="true" className="size-4" />
          {t("verifiedOn", { date: verifiedOn })}
        </p>
      )}
      {licence.needs_update && (
        <p className="inline-flex items-start gap-1.5 text-sm font-semibold text-error">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            {t("needsUpdate")}
            {licence.rejection_reason ? `: ${licence.rejection_reason}` : ""}
          </span>
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {(fileId || documentId) && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11 gap-2"
            disabled={pending}
            aria-label={`${t("open")}: ${kind}`}
            onClick={open}
          >
            <Download aria-hidden="true" className="size-4" />
            {t("open")}
          </Button>
        )}
        {canDecide && licence.has_file && (
          <>
            {!verifiedOn && (
              <ConfirmDialog
                trigger={
                  <Button
                    type="button"
                    className="min-h-11 gap-2"
                    aria-label={`${t("verify")}: ${kind}`}
                  >
                    <CircleCheck aria-hidden="true" className="size-4" />
                    {t("verify")}
                  </Button>
                }
                title={t("verifyTitle", { kind })}
                body={t("verifyBody")}
                confirmLabel={t("verify")}
                pending={pending}
                error={error}
                onConfirm={(reason, close) => decide("verify", reason, close)}
              />
            )}
            <ConfirmDialog
              trigger={
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 border-error text-error"
                  aria-label={`${t("reject")}: ${kind}`}
                >
                  {t("reject")}
                </Button>
              }
              title={t("rejectTitle", { kind })}
              body={t("rejectBody")}
              confirmLabel={t("reject")}
              reasonMinChars={reasonMinChars}
              pending={pending}
              error={error}
              onConfirm={(reason, close) => decide("reject", reason, close)}
            />
          </>
        )}
      </div>
      {message && (
        <p role="status" className="mt-2 text-sm font-semibold text-green-ink">
          {message}
        </p>
      )}
      {error && <InlineAlert className="mt-2">{error}</InlineAlert>}
    </div>
  );
}
