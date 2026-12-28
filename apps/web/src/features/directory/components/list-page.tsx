import { Suspense } from "react";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import type { DirectoryType } from "@acurexpress/db/directory";
import { bookingOpen } from "@/features/booking/open";
import { Link } from "@/i18n/navigation";
import { DIRECTORY_PATHS, parseCursor, parseListParams } from "../links";
import {
  cachedCities,
  cachedOnlineDoctors,
  cachedSearch,
  directoryGate,
  nearestTo,
} from "../server";
import { DirectoryResults } from "./directory-results";
import { SavedPlaceSync } from "./saved-place-sync";
import { SearchForm } from "./search-form";

const TITLE = { shop: "shops", clinic: "clinics", independent_doctor: "doctors" } as const;
export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * A directory list page (docs/specs/listing-l1-public-directory.md §6.1): a static heading, then the
 * search and results per request (behind Suspense, cacheComponents). Loading, empty, error and
 * too-many-requests states are text, never colour alone.
 */
export async function DirectoryListPage({
  type,
  searchParams,
}: {
  type: DirectoryType;
  searchParams: SearchParams;
}) {
  const t = await getTranslations(`directory.${TITLE[type]}`);
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 md:gap-4 md:py-6">
      <header>
        <h1 className="text-xl font-bold text-ink md:text-2xl">{t("title")}</h1>
        <p className="mt-0.5 text-sm text-body md:mt-1 md:text-base">
          {type === "independent_doctor" ? (
            // BP0a B1: the booking wording only while booking is open (read per request).
            <Suspense fallback={t("intro")}>
              <DoctorsIntro />
            </Suspense>
          ) : (
            t("intro")
          )}
        </p>
      </header>
      <Suspense fallback={<ListSkeleton />}>
        <ListBody type={type} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function DoctorsIntro() {
  const [t, open] = await Promise.all([getTranslations("directory.doctors"), bookingOpen()]);
  return open ? t("introBooking") : t("intro");
}

function ListSkeleton() {
  return (
    <div aria-hidden="true" className="grid gap-3 sm:grid-cols-2">
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="h-32 animate-pulse rounded-lg bg-tint-blue-soft motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}

async function ListBody({
  type,
  searchParams,
}: {
  type: DirectoryType;
  searchParams: SearchParams;
}) {
  const t = await getTranslations("directory");
  const p = parseListParams(await searchParams);
  const fromUrl = Boolean(p.pin || p.city);
  const pin = fromUrl ? p.pin : "462001";
  const city = fromUrl ? p.city : "Bhopal";
  const place = [city, pin].filter(Boolean).join(" ");
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // Keyed by the place, so the box follows the URL after the saved-location sync replaces it.
  const form = (
    <SearchForm
      key={`${pin ?? ""}|${city ?? ""}|${p.q ?? ""}`}
      type={type}
      place={pin ?? city ?? ""}
      q={p.q}
      open={p.open}
    />
  );

  const gate = await directoryGate();
  if (gate === "limited")
    return (
      <>
        {form}
        <p role="alert" className="rounded-lg bg-tint-cream p-4 text-ink">
          {t("tooMany")}
        </p>
      </>
    );
  const page =
    gate === "ok"
      ? await cachedSearch({
          type,
          pincode: pin,
          city,
          query: p.q,
          openNow: p.open,
          after: parseCursor(p.after),
        })
      : null;

  if (!page)
    return (
      <>
        {form}
        <div role="alert" className="rounded-lg border border-line bg-panel p-4">
          <p className="font-semibold text-ink">{t("unavailable")}</p>
          <Link
            href={DIRECTORY_PATHS[type]}
            className="mt-2 inline-flex min-h-11 items-center font-semibold text-brand-blue underline"
          >
            {t("retry")}
          </Link>
        </div>
      </>
    );

  const query: Record<string, string> = {};
  if (pin) query.pin = pin;
  if (city) query.city = city;
  if (p.q) query.q = p.q;
  if (p.open) query.open = "1";

  // L1.1 §16.2: doctors near the place, then doctors available online from anywhere (no duplicates).
  if (type === "independent_doctor") {
    const online = p.after ? [] : ((await cachedOnlineDoctors(p.q)) ?? []);
    const nearRefs = new Set(page.rows.map((row) => row.reference));
    const onlineRows = online.filter((row) => !nearRefs.has(row.reference));
    if (page.rows.length > 0 || onlineRows.length > 0)
      return (
        <>
          {!fromUrl && <SavedPlaceSync />}
          {form}
          {page.rows.length > 0 ? (
            <section aria-labelledby="near-title" className="flex flex-col gap-2.5 md:gap-3">
              <h2 id="near-title" className="text-base font-bold text-ink md:text-lg">
                {t("doctorsNear", { place })}
              </h2>
              <DirectoryResults
                type={type}
                initialRows={page.rows}
                initialNext={page.next}
                query={query}
                nonce={nonce}
              />
            </section>
          ) : (
            <p className="rounded-lg border border-line bg-panel p-4 text-ink">
              {t("empty.doctors", { place })}
            </p>
          )}
          {onlineRows.length > 0 && (
            <section aria-labelledby="online-title" className="flex flex-col gap-2.5 md:gap-3">
              <h2 id="online-title" className="text-base font-bold text-ink md:text-lg">
                {t("onlineTitle")}
              </h2>
              <p className="text-sm text-body">{t("onlineIntro")}</p>
              <DirectoryResults
                type={type}
                initialRows={onlineRows}
                initialNext={null}
                query={{}}
                nonce={nonce}
              />
            </section>
          )}
        </>
      );
  }

  if (page.rows.length === 0) {
    // L1.1 §16.1: nearest listed shops or clinics to the PIN (real distance), first page only.
    const nearest = p.after ? [] : await nearestTo(type, pin);
    if (nearest.length > 0)
      return (
        <>
          {!fromUrl && <SavedPlaceSync />}
          {form}
          <p className="rounded-lg border border-line bg-panel p-4 font-semibold text-ink">
            {t(`empty.${TITLE[type]}`, { place })}
          </p>
          <section aria-labelledby="nearest-title" className="flex flex-col gap-2.5 md:gap-3">
            <h2 id="nearest-title" className="text-base font-bold text-ink md:text-lg">
              {t(`nearest.${TITLE[type]}`, { pin: pin ?? "" })}
            </h2>
            <DirectoryResults
              type={type}
              initialRows={nearest}
              initialNext={null}
              query={{}}
              nonce={nonce}
              originPin={pin}
            />
          </section>
        </>
      );
    const cities = await cachedCities(type);
    return (
      <>
        {!fromUrl && <SavedPlaceSync />}
        {form}
        <div className="rounded-lg border border-line bg-panel p-4">
          <p className="font-semibold text-ink">{t(`empty.${TITLE[type]}`, { place })}</p>
          {cities.length > 0 && (
            <>
              <p className="mt-2 text-sm text-body">{t("tryCities")}</p>
              <ul className="mt-1 flex flex-wrap gap-2">
                {cities.map((c) => (
                  <li key={c.city}>
                    <Link
                      href={`${DIRECTORY_PATHS[type]}?city=${encodeURIComponent(c.city)}`}
                      className="inline-flex min-h-11 items-center rounded-full border border-line px-3 text-sm font-semibold text-ink hover:border-brand-blue"
                    >
                      {c.city}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      {!fromUrl && <SavedPlaceSync />}
      {form}
      <p className="text-sm text-body" aria-live="polite">
        {t("resultsFor", { place })}
      </p>
      <DirectoryResults
        type={type}
        initialRows={page.rows}
        initialNext={page.next}
        query={query}
        nonce={nonce}
      />
    </>
  );
}
