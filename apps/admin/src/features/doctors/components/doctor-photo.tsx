"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { removeDoctorPhoto } from "../actions";
import { OpenDoctorFile } from "./doctor-changes";

/** DP1: the approved photo: Open (audited) and Remove with a reason the doctor sees. */
export function DoctorPhoto({
  doctorId,
  fileId,
  removedReason,
  canDecide,
  reasonMinChars,
}: {
  doctorId: string;
  fileId: string | null;
  removedReason: string | null;
  canDecide: boolean;
  reasonMinChars: number;
}) {
  const t = useTranslations("doctors.photo");
  const tErr = useTranslations("doctors.errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!fileId) return <>{removedReason ? t("removed", { reason: removedReason }) : t("none")}</>;
  return (
    <div className="mt-1 flex flex-wrap items-start gap-2">
      <OpenDoctorFile fileId={fileId} label={t("open")} photo />
      {canDecide && (
        <ConfirmDialog
          trigger={
            <Button type="button" variant="outline" className="min-h-11">
              {t("remove")}
            </Button>
          }
          title={t("removeTitle")}
          body={t("removeBody")}
          confirmLabel={t("remove")}
          reasonMinChars={reasonMinChars}
          pending={pending}
          error={error}
          onConfirm={(reason, close) =>
            start(async () => {
              const result = await removeDoctorPhoto({ doctorId, reason });
              if (!result.ok) return setError(tErr(result.error));
              setError(null);
              close();
              router.refresh();
            })
          }
        />
      )}
    </div>
  );
}
