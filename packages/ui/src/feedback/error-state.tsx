"use client";

import { RotateCcw, ServerCrash } from "lucide-react";
import { cn } from "../lib/utils";
import { DevDetailsPanel, hasDetails, type DevDetails } from "./dev-details";
import { useFeedback } from "./feedback-provider";

/**
 * Full-region error state for route error boundaries (error.tsx): friendly title and text, Retry,
 * and developer details only when the provider allows them. Callers pass translated text.
 */
export function ErrorState({
  title,
  body,
  retryLabel,
  onRetry,
  details,
  className,
  secondary,
}: {
  title: string;
  body: string;
  retryLabel: string;
  onRetry: () => void;
  details?: DevDetails | null;
  className?: string;
  secondary?: React.ReactNode;
}) {
  const { showDevDetails } = useFeedback();
  return (
    <div
      role="alert"
      className={cn(
        "mx-auto w-full max-w-xl rounded-[1.25rem] border border-line bg-panel p-6 text-center shadow-[0_8px_30px_rgb(15_27_51/0.06)] sm:p-8",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="mx-auto inline-flex size-14 items-center justify-center rounded-2xl bg-[#fdecec] text-error"
      >
        <ServerCrash className="size-7" />
      </span>
      <h1 className="mt-4 text-xl font-bold text-ink sm:text-2xl">{title}</h1>
      <p className="mt-2 text-base text-body">{body}</p>
      <div className="mt-6 flex flex-col items-center justify-center gap-2 sm:flex-row">
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-brand-blue px-5 font-semibold text-white hover:bg-deep-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <RotateCcw aria-hidden="true" className="size-5" />
          {retryLabel}
        </button>
        {secondary}
      </div>
      {showDevDetails && hasDetails(details) && <DevDetailsPanel details={details} />}
    </div>
  );
}
