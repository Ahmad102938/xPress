"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { EyeOff, Eye } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, InlineAlert } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { setListingHidden } from "../actions";

/** Hide (with a staff-only reason) or show a listing (L1 §5.3). */
export function HideControls({
  applicationId,
  hidden,
  reasonMinChars,
}: {
  applicationId: string;
  hidden: boolean;
  reasonMinChars: number;
}) {
  const t = useTranslations("listings.hide");
  const tErr = useTranslations("listings.errors");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (reason: string, close: () => void) =>
    start(async () => {
      setError(null);
      const result = await setListingHidden({ applicationId, hidden: !hidden, reason });
      if (!result.ok) {
        setError(tErr(result.error));
        return;
      }
      close();
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-2">
      <ConfirmDialog
        trigger={
          <Button type="button" variant="outline" className="min-h-11 gap-2 self-start">
            {hidden ? (
              <Eye aria-hidden="true" className="size-4" />
            ) : (
              <EyeOff aria-hidden="true" className="size-4" />
            )}
            {hidden ? t("show") : t("hide")}
          </Button>
        }
        title={hidden ? t("showTitle") : t("hideTitle")}
        body={hidden ? t("showBody") : t("hideBody")}
        confirmLabel={hidden ? t("show") : t("hide")}
        {...(hidden ? {} : { reasonMinChars })}
        pending={pending}
        error={error}
        onConfirm={(reason, close) => run(reason, close)}
      />
      {error && <InlineAlert>{error}</InlineAlert>}
    </div>
  );
}
