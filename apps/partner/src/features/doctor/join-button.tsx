"use client";

import { Video } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { useNotConnected } from "@/features/portal-shell/not-connected";

/** Join: disabled outside the join window (from data); UI only (notConnected). */
export function JoinButton({ joinable }: { joinable: boolean }) {
  const t = useTranslations("portal.doctor.dashboard");
  const notConnected = useNotConnected();
  return (
    <button
      type="button"
      disabled={!joinable}
      onClick={notConnected}
      title={joinable ? undefined : t("joinHint")}
      aria-describedby={joinable ? undefined : "join-hint"}
      className={cn(
        "inline-flex min-h-11 items-center gap-2 rounded-xl px-4 font-semibold focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none",
        joinable
          ? "bg-brand-green text-white hover:bg-[#126b33]"
          : "cursor-not-allowed bg-page text-body ring-1 ring-line",
      )}
    >
      <Video aria-hidden="true" className="size-4" />
      {t("join")}
    </button>
  );
}
