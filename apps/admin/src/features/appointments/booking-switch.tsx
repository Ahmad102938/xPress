"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { card } from "@/lib/ui";
import { setBookingOpen } from "./actions";

/** C7a: the clinic booking switch (Super Admin). The web flag must also be on for patients to see booking. */
export function BookingSwitch({ open }: { open: boolean }) {
  const t = useTranslations("appointments");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <section aria-labelledby="booking-switch-title" className={`${card} p-4 sm:p-5`}>
      <h2 id="booking-switch-title" className="text-lg font-bold text-ink">
        {t("switchTitle")}
      </h2>
      <p className="mt-1 text-sm text-ink">{open ? t("switchOn") : t("switchOff")}</p>
      <p className="text-xs text-body">{t("switchHint")}</p>
      <div className="mt-3">
        <ConfirmDialog
          trigger={
            <Button type="button" variant="outline" className="min-h-11">
              {open ? t("close") : t("open")}
            </Button>
          }
          title={open ? t("closeTitle") : t("openTitle")}
          body={open ? t("closeBody") : t("openBody")}
          confirmLabel={open ? t("close") : t("open")}
          pending={pending}
          error={error}
          onConfirm={(_r, close) =>
            start(async () => {
              const r = await setBookingOpen({ open: !open });
              if (!r.ok) return setError(t("error"));
              setError(null);
              close();
              router.refresh();
            })
          }
        />
      </div>
    </section>
  );
}
