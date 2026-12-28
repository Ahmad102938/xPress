"use client";

import { useState } from "react";
import { Building2, Settings2, Video } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useNotConnected } from "@/features/portal-shell/not-connected";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { ToggleCard } from "@/features/portal-shell/ui/choice-cards";

/** Booking modes as two explicit toggles (offline at clinic, online). Changing one calls notConnected(). */
export function BookingModesCard({
  offline,
  online,
  href,
}: {
  offline: boolean;
  online: boolean;
  href: string;
}) {
  const t = useTranslations("portal");
  const notConnected = useNotConnected();
  const [modes, setModes] = useState({ offline, online });
  return (
    <Card
      title={t("clinic.dashboard.modesTitle")}
      description={t("clinic.dashboard.modesSub")}
      icon={Settings2}
      className="h-full"
    >
      <div className="grid gap-3">
        <ToggleCard
          icon={<Building2 className="size-4" />}
          title={t("modes.offline")}
          checked={modes.offline}
          onChange={(v) => {
            setModes((m) => ({ ...m, offline: v }));
            notConnected();
          }}
        />
        <ToggleCard
          icon={<Video className="size-4" />}
          title={t("modes.online")}
          checked={modes.online}
          onChange={(v) => {
            setModes((m) => ({ ...m, online: v }));
            notConnected();
          }}
        />
      </div>
      <Link href={href} className={`${buttonClass.secondary} mt-3 w-full md:mt-4`}>
        {t("clinic.dashboard.manageModes")}
      </Link>
    </Card>
  );
}
