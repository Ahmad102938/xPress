"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
} from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { cancelAppointment } from "./actions";

/** C7a, PA1 §5.3: Cancel with its confirm dialog, shared by the list and the detail page; refreshes on success. */
export function CancelButton({
  id,
  when,
  small = false,
}: {
  id: string;
  when: string;
  small?: boolean;
}) {
  const t = useTranslations("appointments");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size={small ? "sm" : "default"}
            className={
              small ? "min-h-9 px-3 text-[13px] pointer-coarse:min-h-11" : "min-h-11 self-start"
            }
          >
            {t("cancel")}
            <span className="sr-only">: {when}</span>
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogTitle>{t("cancelTitle")}</AlertDialogTitle>
          <AlertDialogDescription>{t("cancelBody")}</AlertDialogDescription>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <AlertDialogCancel>{t("keep")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await cancelAppointment({ id });
                  if (!r.ok)
                    return setError(
                      t.has(`errors.${r.error}` as never)
                        ? t(`errors.${r.error}` as never)
                        : t("errors.unavailable"),
                    );
                  setError(null);
                  router.refresh();
                })
              }
            >
              {t("cancelConfirm")}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      {error && (
        <p role="alert" className="basis-full text-sm font-semibold text-error">
          {error}
        </p>
      )}
    </>
  );
}
