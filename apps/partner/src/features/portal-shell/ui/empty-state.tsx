import { cn } from "@acurexpress/ui";

/**
 * Empty state with a small original inline-SVG illustration (no faces, no external images).
 * Decorative: the SVG is aria-hidden; the title and body carry the meaning.
 */
export type Illustration = "storefront" | "calendar" | "mailbox" | "wallet" | "folder";

const STROKE = "#0a2e9e";
const FILL = "#eaf1ff";
const ACCENT = "#155dfc";

function Art({ kind }: { kind: Illustration }) {
  switch (kind) {
    case "storefront":
      return (
        <>
          <rect
            x="22"
            y="44"
            width="76"
            height="46"
            rx="4"
            fill={FILL}
            stroke={STROKE}
            strokeWidth="2.5"
          />
          <path
            d="M18 44 26 26h68l8 18Z"
            fill="#fff"
            stroke={STROKE}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path
            d="M18 44c0 6 4.5 9 9.7 9s9.6-3 9.6-9c0 6 4.4 9 9.6 9s9.7-3 9.7-9c0 6 4.4 9 9.6 9s9.6-3 9.6-9c0 6 4.5 9 9.7 9S102 50 102 44"
            fill="none"
            stroke={STROKE}
            strokeWidth="2.5"
          />
          <rect
            x="34"
            y="62"
            width="20"
            height="28"
            rx="2"
            fill="#fff"
            stroke={STROKE}
            strokeWidth="2.5"
          />
          <rect
            x="62"
            y="62"
            width="24"
            height="16"
            rx="2"
            fill="#fff"
            stroke={STROKE}
            strokeWidth="2.5"
          />
          <path d="M70 70h8M74 66v8" stroke={ACCENT} strokeWidth="2.5" strokeLinecap="round" />
        </>
      );
    case "calendar":
      return (
        <>
          <rect
            x="18"
            y="26"
            width="70"
            height="62"
            rx="6"
            fill={FILL}
            stroke={STROKE}
            strokeWidth="2.5"
          />
          <path d="M18 42h70" stroke={STROKE} strokeWidth="2.5" />
          <path d="M34 20v12M72 20v12" stroke={STROKE} strokeWidth="2.5" strokeLinecap="round" />
          <path
            d="M30 54h8M46 54h8M62 54h8M30 68h8M46 68h8"
            stroke={STROKE}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="86" cy="78" r="17" fill="#fff" stroke={STROKE} strokeWidth="2.5" />
          <path
            d="M86 69v10l6 4"
            stroke={ACCENT}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );
    case "mailbox":
      return (
        <>
          <path
            d="M30 40h44a16 16 0 0 1 16 16v26H30Z"
            fill={FILL}
            stroke={STROKE}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path
            d="M30 40a16 16 0 0 0-16 16v26h32V56a16 16 0 0 0-16-16Z"
            fill="#fff"
            stroke={STROKE}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path d="M60 82v14" stroke={STROKE} strokeWidth="2.5" strokeLinecap="round" />
          <path
            d="M66 40V22h16v10H66"
            fill="#fff"
            stroke={ACCENT}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path d="M22 58h16" stroke={STROKE} strokeWidth="2.5" strokeLinecap="round" />
        </>
      );
    case "wallet":
      return (
        <>
          <path
            d="M24 38 74 24l6 14"
            fill="#fff"
            stroke={STROKE}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <rect
            x="18"
            y="38"
            width="80"
            height="52"
            rx="7"
            fill={FILL}
            stroke={STROKE}
            strokeWidth="2.5"
          />
          <path
            d="M98 54H80a10 10 0 0 0 0 20h18Z"
            fill="#fff"
            stroke={STROKE}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="82" cy="64" r="3.5" fill={ACCENT} />
        </>
      );
    case "folder":
      return (
        <>
          <path
            d="M16 34a6 6 0 0 1 6-6h22l8 9h44a6 6 0 0 1 6 6v41a6 6 0 0 1-6 6H22a6 6 0 0 1-6-6Z"
            fill={FILL}
            stroke={STROKE}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <rect
            x="34"
            y="46"
            width="34"
            height="40"
            rx="3"
            fill="#fff"
            stroke={STROKE}
            strokeWidth="2.5"
          />
          <path
            d="M41 56h20M41 64h20M41 72h12"
            stroke={STROKE}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="82" cy="76" r="11" fill="#fff" stroke={ACCENT} strokeWidth="2.5" />
          <path
            d="m77 76 3.5 3.5L87 73"
            fill="none"
            stroke={ACCENT}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );
  }
}

export function EmptyState({
  illustration,
  title,
  body,
  action,
  className,
  compact = false,
}: {
  illustration: Illustration;
  title: string;
  body?: string;
  action?: React.ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center px-4 text-center",
        compact ? "py-4 md:py-6" : "py-7 md:py-12",
        className,
      )}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 116 110"
        className={cn("shrink-0", compact ? "h-16 w-auto" : "h-24 w-auto")}
        data-illustration={illustration}
      >
        <Art kind={illustration} />
      </svg>
      <p className="mt-3 text-base font-semibold text-ink md:mt-4">{title}</p>
      {body && <p className="mt-1 max-w-md text-sm text-body">{body}</p>}
      {action && <div className="mt-3 md:mt-4">{action}</div>}
    </div>
  );
}
