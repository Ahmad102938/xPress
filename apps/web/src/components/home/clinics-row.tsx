import { useTranslations } from "next-intl";
import { DirectoryHomeRow } from "@/features/directory/components/home-row";

/** Real clinics near the saved place (docs/specs/listing-l1-public-directory.md §6.4). */
export function ClinicsRow() {
  const t = useTranslations("clinics");
  return (
    <DirectoryHomeRow
      type="clinic"
      id="clinics-title"
      title={t("title")}
      className="rounded-xl bg-tint-green p-3 md:p-4 md:p-5"
    />
  );
}
