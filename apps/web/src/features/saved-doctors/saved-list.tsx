"use client";

import { useState, useTransition } from "react";
import { Bookmark, UserRoundX } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Button, RegisteredBadge, useFeedback, VerifiedBadge } from "@acurexpress/ui";
import { DoctorPhoto } from "@/features/directory/doctor/doctor-photo";
import { ProfileLink } from "@/features/directory/components/profile-link";
import { Link, useRouter } from "@/i18n/navigation";
import { saveDoctor, unsaveDoctor } from "./actions";
import type { SavedDoctor } from "./data";

/** DP4 §5: the saved doctors, with Remove (and Undo while the doctor is listed). */
export function SavedDoctorList({ items }: { items: SavedDoctor[] }) {
  const t = useTranslations("account.saved");
  const format = useFormatter();
  const router = useRouter();
  const { toast } = useFeedback();
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [pending, start] = useTransition();
  const hide = (reference: string, on: boolean) =>
    setRemoved((s) => {
      const next = new Set(s);
      if (on) next.add(reference);
      else next.delete(reference);
      return next;
    });
  const failed = (error: "not_found" | "limit_reached" | "unavailable") =>
    toast({ variant: "error", title: t(`errors.${error}`) });

  const undo = (d: SavedDoctor) =>
    start(async () => {
      const r = await saveDoctor(d.reference).catch(() => null);
      if (!r?.ok) return failed(r?.error ?? "unavailable");
      hide(d.reference, false);
      router.refresh();
    });
  const remove = (d: SavedDoctor) =>
    start(async () => {
      const r = await unsaveDoctor(d.reference).catch(() => null);
      if (!r?.ok) return failed(r?.error ?? "unavailable");
      hide(d.reference, true);
      toast({
        variant: "success",
        title: d.listed ? t("removed", { name: d.name }) : t("goneRemoved"),
        // A doctor who is not listed cannot be saved again, so there is nothing to offer.
        ...(d.listed ? { action: { label: t("undo"), onAction: () => undo(d) } } : {}),
      });
      router.refresh();
    });

  const shown = items.filter((d) => !removed.has(d.reference));
  if (shown.length === 0)
    return (
      <div className="panel flex flex-col items-center gap-2.5 border border-line p-5 text-center md:gap-3 md:p-8">
        <span
          aria-hidden="true"
          className="flex size-12 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
        >
          <Bookmark className="size-6" />
        </span>
        <p className="font-semibold text-ink">{t("empty")}</p>
        <p className="text-sm text-body">{t("emptyHint")}</p>
        <Button asChild>
          <Link href="/doctors">{t("find")}</Link>
        </Button>
      </div>
    );
  return (
    <ul className="grid gap-3 md:grid-cols-2 md:gap-4 lg:grid-cols-3">
      {shown.map((d) => {
        const date = t("savedOn", {
          date: format.dateTime(new Date(d.saved_at), {
            dateStyle: "medium",
            timeZone: "Asia/Kolkata",
          }),
        });
        return (
          <li
            key={d.reference}
            className="panel flex min-w-0 flex-col gap-3 border border-line p-3 md:p-4"
          >
            <div className="flex items-start gap-3">
              {d.listed ? (
                <DoctorPhoto
                  reference={d.reference}
                  photo={d.photo ?? null}
                  name={d.name}
                  alt=""
                  className="size-14"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-page text-body"
                >
                  <UserRoundX className="size-6" />
                </span>
              )}
              <div className="grid min-w-0 gap-1">
                <h2 className="text-sm leading-5 font-semibold break-words text-ink md:text-base">
                  {d.listed ? (
                    <ProfileLink type="doctor" reference={d.reference}>
                      {d.name}
                    </ProfileLink>
                  ) : (
                    t("gone")
                  )}
                </h2>
                {d.listed && (
                  <>
                    <div>{d.verified ? <VerifiedBadge /> : <RegisteredBadge />}</div>
                    <p className="text-[13px] leading-5 text-body md:text-sm">
                      {[d.speciality, d.city].filter(Boolean).join(" · ")}
                    </p>
                  </>
                )}
                <p className="text-[13px] leading-5 text-body">{date}</p>
              </div>
            </div>
            <div className="mt-auto flex gap-2">
              {d.listed && (
                <Button asChild className="min-h-11 flex-1">
                  <Link href={`/doctors/${d.reference}`}>
                    {t("view")}
                    <span className="sr-only">: {d.name}</span>
                  </Link>
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                className="min-h-11 flex-1"
                disabled={pending}
                onClick={() => remove(d)}
              >
                {t("remove")}
                <span className="sr-only">: {d.listed ? d.name : `${t("gone")}, ${date}`}</span>
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
