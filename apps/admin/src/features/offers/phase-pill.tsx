import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { OfferPhase } from "./model";

const TONE: Partial<Record<OfferPhase, string>> = {
  live: "bg-green-ink text-white",
  waiting: "bg-amber text-on-amber",
  used_up: "bg-amber text-on-amber",
  scheduled: "bg-deep-blue text-white",
};

/** Where an offer stands, in words. */
export function PhasePill({ phase }: { phase: OfferPhase }) {
  const t = useTranslations("offers.phase");
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold",
        TONE[phase] ?? "border border-line bg-panel text-ink",
      )}
    >
      {t(phase)}
    </span>
  );
}
