import type { ReactNode } from "react";
import { Phone, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import { cardClass } from "@/features/directory/clinic/chips";
import { telHref } from "@/features/directory/links";
import { Link } from "@/i18n/navigation";

/** One message and its ways forward. `page` replaces the steps; otherwise it sits above them. */
export function BookingNotice({
  children,
  actions,
  page = false,
  alert = false,
  id,
}: {
  children: ReactNode;
  actions?: ReactNode;
  page?: boolean;
  alert?: boolean;
  id?: string;
}) {
  return (
    <div
      id={id}
      role={alert ? "alert" : undefined}
      className={cn(
        "flex scroll-mt-32 items-start gap-3",
        page
          ? cn(cardClass, "max-w-2xl p-5 md:p-6")
          : "rounded-card border border-warning-line bg-tint-amber p-4",
      )}
    >
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-warning-ink" />
      <div className="grid min-w-0 gap-3">
        <div
          className={page ? "text-[17px] leading-6 font-semibold text-ink" : "font-medium text-ink"}
        >
          {children}
        </div>
        {actions && <div className="flex flex-wrap gap-2 empty:hidden">{actions}</div>}
      </div>
    </div>
  );
}

export function CallClinic({ phone }: { phone: string | undefined }) {
  const t = useTranslations("booking");
  const tel = telHref(phone);
  if (!tel) return null;
  return (
    <Button asChild>
      <a href={tel}>
        <Phone aria-hidden="true" />
        {t("callClinic")}
      </a>
    </Button>
  );
}

export function OtherDoctors({ clinic }: { clinic: string }) {
  const t = useTranslations("booking");
  return (
    <Button asChild variant="outline">
      <Link href={`/clinics/${clinic}#doctors`}>{t("otherDoctors")}</Link>
    </Button>
  );
}
