import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Hourglass, Search } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { partnerTypeFromSlug } from "@acurexpress/core";
import { cn, FieldError, InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { parseSearch, parseView, queuePage, queueSummary } from "@/features/review/data";
import { QueueList } from "@/features/review/components/queue-list";
import { QueueTabs } from "@/features/review/components/queue-tabs";
import { ShopsTabs, showsShopsTabs } from "@/features/shops/components/shops-tabs";
import { ClinicsTabs } from "@/features/clinics/components/clinics-tabs";
import { DoctorsTabs } from "@/features/doctors/components/doctors-tabs";
import { waitingAge } from "@/lib/age";
import { card, field, secondaryButton, textLink } from "@/lib/ui";

const SLUGS = ["shop", "clinic", "doctor"] as const;
type Slug = (typeof SLUGS)[number];
const isSlug = (value: string): value is Slug => (SLUGS as readonly string[]).includes(value);

export async function generateMetadata({ params }: PageProps<"/queues/[type]">): Promise<Metadata> {
  const { type } = await params;
  if (!isSlug(type)) return {};
  const t = await getTranslations("queues");
  const tTypes = await getTranslations("partnerTypes");
  return { title: t("metaTitle", { type: tTypes(type) }) };
}

/** A2 queue (docs/specs/admin-a2-review-queues.md §9.1). Guarded by partner.<type>.read. */
export default async function QueuePage({ params, searchParams }: PageProps<"/queues/[type]">) {
  const { type: slug } = await params;
  const type = partnerTypeFromSlug(slug);
  if (!isSlug(slug) || !type) notFound();
  const staff = await requireStaff(`partner.${slug}.read`);
  const t = await getTranslations("review");
  const tTypes = await getTranslations("partnerTypes");
  const tAge = await getTranslations("age");
  const query = await searchParams;
  const view = parseView(query.view);
  const search = parseSearch(query.q);
  const [summary, page] = await Promise.all([queueSummary(type), queuePage(type, view, search.q)]);
  const oldest = waitingAge(summary.find((row) => row.view_name === "hcq")?.oldest_at ?? null);
  const typeLabel = tTypes(slug);

  return (
    <StaffShell staff={staff}>
      <PageHeader
        title={typeLabel}
        description={t("queue.subtitle", { type: typeLabel.toLowerCase() })}
        actions={
          <p className="inline-flex items-center gap-1.5 rounded-full bg-panel px-3 py-1.5 text-sm text-body ring-1 ring-line">
            <Hourglass aria-hidden="true" className="size-4" />
            {oldest
              ? t("queue.oldestWaiting", { age: tAge(oldest.unit, { count: oldest.count }) })
              : t("queue.nothingWaiting")}
          </p>
        }
      />
      {showsShopsTabs(slug) && (
        <div className="mt-4 md:mt-6">
          <ShopsTabs current="applications" />
        </div>
      )}
      {/* C2b-2: clinic applications and clinic records side by side. */}
      {slug === "clinic" && (
        <div className="mt-4 md:mt-6">
          <ClinicsTabs current="applications" />
        </div>
      )}
      {/* C3a: doctor applications and doctor records side by side. */}
      {slug === "doctor" && (
        <div className="mt-4 md:mt-6">
          <DoctorsTabs current="applications" />
        </div>
      )}
      <div
        className={
          showsShopsTabs(slug) || slug === "clinic" || slug === "doctor"
            ? "mt-3 md:mt-4"
            : "mt-4 md:mt-6"
        }
      >
        <QueueTabs slug={slug} view={view} q={search.q} summary={summary} />
      </div>
      <form
        method="get"
        role="search"
        className={cn(card, "mt-3 flex flex-wrap items-end gap-3 p-4 md:mt-4")}
      >
        <input type="hidden" name="view" value={view} />
        <label className="flex min-w-56 flex-1 flex-col text-sm font-semibold text-ink">
          {t("queue.searchLabel")}
          <span className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 mt-0.5 size-4 -translate-y-1/2 text-muted"
            />
            <input
              name="q"
              type="search"
              defaultValue={typeof query.q === "string" ? query.q.slice(0, 100) : ""}
              maxLength={100}
              aria-invalid={search.tooShort ? true : undefined}
              aria-describedby={search.tooShort ? "queue-search-hint" : undefined}
              className={cn(field, "pl-9")}
            />
          </span>
        </label>
        <button type="submit" className={secondaryButton}>
          {t("queue.search")}
        </button>
        {(search.q || search.tooShort) && (
          <a href={`/queues/${slug}?view=${view}`} className={textLink}>
            {t("queue.clear")}
          </a>
        )}
        {search.tooShort && (
          <FieldError id="queue-search-hint" className="w-full">
            {t("queue.searchHint")}
          </FieldError>
        )}
      </form>
      {"error" in page ? (
        <InlineAlert className="mt-3 md:mt-4">{t(`errors.${page.error}`)}</InlineAlert>
      ) : (
        <QueueList
          key={`${view}:${search.q ?? ""}`}
          slug={slug}
          view={view}
          q={search.q}
          initialRows={page.rows}
          initialHasMore={page.hasMore}
        />
      )}
    </StaffShell>
  );
}
