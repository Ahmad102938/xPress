"use client";

import { useState } from "react";
import { KeyRound } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { respondOwnerTransfer } from "./actions";
import type { OwnerTransfer } from "./data";

/**
 * C10b (docs/specs/clinic-c10b-ownership-transfer.md §8): HCQ's ownership proposal. The proposed clinic admin
 * accepts with their own partner consents, or declines; the owner only sees it. Rules live in the database.
 */
export function OwnerTransferBanner({
  workspaceId,
  transfer,
}: {
  workspaceId: string;
  transfer: OwnerTransfer;
}) {
  const t = useTranslations("portal.ownerTransfer");
  const tReview = useTranslations("review");
  const tErr = useTranslations("portal.shop.errors");
  const format = useFormatter();
  const router = useRouter();
  const { toast } = useFeedback();
  const [agree, setAgree] = useState(false);
  const [listing, setListing] = useState(false);
  const [busy, setBusy] = useState(false);
  const expires = transfer.expiresAt
    ? format.dateTime(new Date(transfer.expiresAt), {
        dateStyle: "medium",
        timeZone: "Asia/Kolkata",
      })
    : "";
  const respond = async (accept: boolean) => {
    setBusy(true);
    const result = await respondOwnerTransfer({
      workspaceId,
      transferId: transfer.id,
      accept,
      agreementVersion: accept ? transfer.agreementVersion : null,
      listingVersion: accept ? transfer.listingVersion : null,
    }).catch(() => ({ ok: false, error: "unavailable" }) as const);
    setBusy(false);
    if (!result.ok) {
      const key = tErr.has(result.error as never) ? result.error : "unavailable";
      toast({ variant: "error", title: tErr("title"), description: tErr(key as never) });
      return;
    }
    toast({ variant: "success", title: accept ? t("accepted") : t("declined") });
    router.refresh();
  };
  return (
    <Card title={t("title")} icon={KeyRound}>
      <div className="grid gap-3 px-4 pb-3.5 text-sm sm:px-5 md:pb-5">
        {!transfer.mine ? (
          <p role="status" className="text-ink">
            {t("ownerView", { name: transfer.toName ?? "", date: expires })}
          </p>
        ) : (
          <>
            <p className="text-ink">
              {t("mineView", { date: expires })}{" "}
              {transfer.oldOwnerStays ? t("oldOwnerStays") : t("oldOwnerLeaves")}
            </p>
            <label className="flex min-h-11 items-start gap-3 text-body">
              <input
                type="checkbox"
                className="mt-1 size-5"
                checked={agree}
                onChange={(e) => setAgree(e.target.checked)}
              />
              <span>
                {tReview("agreement", { version: transfer.agreementVersion ?? "" })}{" "}
                <a
                  href="/legal/partnerAgreement"
                  target="_blank"
                  rel="noopener"
                  className="font-semibold text-brand-blue underline"
                >
                  {tReview("agreementLink")}
                </a>
              </span>
            </label>
            <label className="flex min-h-11 items-start gap-3 text-body">
              <input
                type="checkbox"
                className="mt-1 size-5"
                checked={listing}
                onChange={(e) => setListing(e.target.checked)}
              />
              <span>{tReview("listing", { version: transfer.listingVersion ?? "" })}</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={buttonClass.primary}
                disabled={busy || !agree || !listing}
                onClick={() => respond(true)}
              >
                {t("accept")}
              </button>
              <button
                type="button"
                className={buttonClass.outline}
                disabled={busy}
                onClick={() => respond(false)}
              >
                {t("decline")}
              </button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
