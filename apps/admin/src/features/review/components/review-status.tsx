import { CircleCheck, CircleSlash, Eye, Inbox, PauseCircle, PenLine, FilePen } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { ReviewStatus } from "../schema";

const ICONS: Record<ReviewStatus, typeof Inbox> = {
  draft: FilePen,
  submitted: Inbox,
  under_review: Eye,
  needs_changes: PenLine,
  approved: CircleCheck,
  rejected: CircleSlash,
  suspended: PauseCircle,
};
const TONES: Record<ReviewStatus, string> = {
  draft: "bg-page text-body",
  submitted: "bg-tint-blue text-deep-blue",
  under_review: "bg-[#e6f7f7] text-[#0b5e5d]",
  needs_changes: "bg-tint-cream text-warning",
  approved: "bg-tint-green text-green-ink",
  rejected: "bg-[#fdecec] text-[#a1121a]",
  suspended: "bg-page text-body",
};

/** Application status as icon plus text (never colour alone). */
export function ReviewStatusLabel({
  status,
  className,
}: {
  status: ReviewStatus;
  className?: string;
}) {
  const t = useTranslations("review.status");
  const Icon = ICONS[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        TONES[status],
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {t(status)}
    </span>
  );
}
