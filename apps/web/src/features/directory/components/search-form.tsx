import { Search } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { DirectoryType } from "@acurexpress/db/directory";

const field =
  "min-h-11 w-full rounded-md border border-input bg-panel px-3 text-base focus-visible:border-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue/30 focus-visible:outline-none";

/** A plain GET form (works without JavaScript): place (city or PIN), name, and open now for shops. */
export async function SearchForm({
  type,
  place,
  q,
  open,
}: {
  type: DirectoryType;
  place: string;
  q: string | null;
  open: boolean;
}) {
  const t = await getTranslations("directory.search");
  return (
    <form
      method="get"
      role="search"
      aria-label={t("label")}
      className="grid grid-cols-2 items-end gap-x-2.5 gap-y-2.5 rounded-lg border border-line bg-panel p-3 sm:grid-cols-[1fr_1fr_auto] sm:gap-3"
    >
      <div>
        <label htmlFor="directory-place" className="block text-sm font-semibold text-ink">
          {t("place")}
        </label>
        <input
          id="directory-place"
          name="place"
          defaultValue={place}
          maxLength={60}
          autoComplete="postal-code"
          className={field}
        />
      </div>
      <div>
        <label htmlFor="directory-q" className="block text-sm font-semibold text-ink">
          {t("name")}
        </label>
        <input id="directory-q" name="q" defaultValue={q ?? ""} maxLength={60} className={field} />
      </div>
      <div className="col-span-2 flex items-center gap-3 sm:col-span-1">
        {type === "shop" && (
          <label className="inline-flex min-h-11 shrink-0 items-center gap-2 text-sm font-semibold text-ink">
            <input
              type="checkbox"
              name="open"
              value="1"
              defaultChecked={open}
              className="size-4 accent-brand-blue"
            />
            {t("openNow")}
          </label>
        )}
        <button
          type="submit"
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md bg-brand-blue px-4 font-semibold whitespace-nowrap text-white hover:bg-deep-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none sm:flex-none"
        >
          <Search aria-hidden="true" className="size-4" />
          {t("submit")}
        </button>
      </div>
    </form>
  );
}
