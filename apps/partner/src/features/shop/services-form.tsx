"use client";

import { BadgeCheck, CalendarCheck, Headset, Package, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ShopServicesVM } from "@/portal/data";
import { ToggleCard } from "@/features/portal-shell/ui/choice-cards";
import { ExampleSection } from "@/features/portal-shell/ui/example-section";
import { PortalForm, usePortalForm } from "@/features/portal-shell/ui/form";

const ICONS = {
  booking_assistance: CalendarCheck,
  customer_support: Headset,
  order_coordination: Package,
  other_approved: Sparkles,
} as const;

/**
 * Shop services: four cards with switches; nothing is saved (notConnected). S-UI1 §6.4: a real shop
 * sees the example (`example`): the Example pill and disabled switches, until services are built.
 */
export function ShopServicesForm({
  vm,
  example = false,
}: {
  vm: ShopServicesVM;
  example?: boolean;
}) {
  const t = useTranslations("portal.shop.services");
  const form = usePortalForm(vm);
  if (example)
    return (
      <ExampleSection note className="mt-3.5 md:mt-5">
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
          {vm.services.map((s) => {
            const Icon = ICONS[s.key];
            return (
              <li key={s.key} className="min-w-0">
                <ToggleCard
                  icon={<Icon className="size-5" />}
                  title={t(`${s.key}.title`)}
                  description={t(`${s.key}.body`)}
                  checked={s.enabled}
                  disabled
                  onChange={() => {}}
                />
              </li>
            );
          })}
        </ul>
      </ExampleSection>
    );
  return (
    <PortalForm id="shop-services" form={form}>
      <ul className="mt-3.5 grid gap-4 md:mt-5 md:grid-cols-2">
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
      <p className="mt-3 flex items-center gap-2 text-sm text-body md:mt-4">
        <BadgeCheck aria-hidden="true" className="size-4 text-brand-blue" />
        {t("caption")}
      </p>
    </PortalForm>
  );
}
