"use client";

import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  RegisteredBadge,
  VerifiedBadge,
} from "@acurexpress/ui";

/** "What we check": the two public levels in plain words (Addendum B). The page's badge comes from the database. */
export function CheckDialog() {
  const t = useTranslations("directory.doctor");
  return (
    <Dialog>
      <DialogTrigger className="inline-flex min-h-11 cursor-pointer items-center text-[13px] font-semibold text-brand-blue underline-offset-4 hover:underline md:text-sm">
        {t("check.open")}
      </DialogTrigger>
      <DialogContent closeLabel={t("check.close")}>
        <DialogTitle className="pr-8">{t("check.open")}</DialogTitle>
        <DialogDescription>{t("check.intro")}</DialogDescription>
        <div className="grid gap-2">
          <VerifiedBadge />
          <p className="text-sm text-ink">{t("check.verified")}</p>
          <ul className="list-disc pl-5 text-sm text-ink">
            {(["registration", "qualifications", "identity", "agreement"] as const).map((key) => (
              <li key={key}>{t(`check.items.${key}`)}</li>
            ))}
          </ul>
        </div>
        <div className="grid gap-2">
          <RegisteredBadge />
          <p className="text-sm text-ink">{t("check.registered")}</p>
        </div>
        <p className="border-t border-line pt-3 text-sm text-body">{t("check.note")}</p>
      </DialogContent>
    </Dialog>
  );
}
