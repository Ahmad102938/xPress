"use client";

import { BadgeCheck, CalendarCheck, Headset, Package, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ShopServicesVM } from "@/portal/data";
import { ToggleCard } from "@/features/portal-shell/ui/choice-cards";
import { PortalForm, usePortalForm } from "@/features/portal-shell/ui/form";

const ICONS = {
  booking_assistance: CalendarCheck,
  customer_support: Headset,
  order_coordination: Package,
  other_approved: Sparkles,
} as const;

/** Shop services: four cards with switches; nothing is saved (notConnected). */
export function ShopServicesForm({ vm }: { vm: ShopServicesVM }) {
  const t = useTranslations("portal.shop.services");
  const form = usePortalForm(vm);
  return (
    <PortalForm id="shop-services" form={form}>
      <ul className="mt-5 grid gap-4 md:grid-cols-2">
        {form.values.services.map((s) => {
          const Icon = ICONS[s.key];
          return (
            <li key={s.key}>
              <ToggleCard
                icon={<Icon className="size-5" />}
                title={t(`${s.key}.title`)}
                description={t(`${s.key}.body`)}
                note={
                  s.key === "order_coordination" || s.key === "other_approved" ? (
                    <span className="inline-flex rounded-full bg-page px-2 py-0.5 text-xs font-semibold text-body ring-1 ring-line">
                      {t(`${s.key}.note`)}
                    </span>
                  ) : undefined
                }
                checked={s.enabled}
                onChange={(enabled) =>
                  form.update({
                    services: form.values.services.map((x) =>
                      x.key === s.key ? { ...x, enabled } : x,
                    ),
                  })
                }
              />
            </li>
          );
        })}
      </ul>
      <p className="mt-4 flex items-center gap-2 text-sm text-body">
        <BadgeCheck aria-hidden="true" className="size-4 text-brand-blue" />
        {t("caption")}
      </p>
    </PortalForm>
  );
}
