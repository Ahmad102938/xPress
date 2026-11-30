import { CircleCheck, CircleSlash } from "lucide-react";
import { getTranslations } from "next-intl/server";

/** Staff status as icon plus text. */
export async function StatusLabel({ status }: { status: "active" | "deactivated" }) {
  const t = await getTranslations("staff.status");
  const Icon = status === "active" ? CircleCheck : CircleSlash;
  return (
    <span
      className={`inline-flex items-center gap-1 text-sm font-semibold ${status === "active" ? "text-green-ink" : "text-muted"}`}
    >
      <Icon aria-hidden="true" className="size-4" />
      {t(status)}
    </span>
  );
}
