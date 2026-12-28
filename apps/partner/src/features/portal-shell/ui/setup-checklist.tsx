import { ChevronRight, type LucideIcon } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Fold, FoldBody, FoldButton, FoldText } from "./fold";
import { Status } from "./status";

/** Setup checklist: progress ring plus rows that link to the page or section that finishes each step. */
export function ProgressRing({ value, label }: { value: number; label: string }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  return (
    <span
      role="img"
      aria-label={label}
      className="relative inline-flex size-14 shrink-0 items-center justify-center"
    >
      <svg aria-hidden="true" viewBox="0 0 52 52" className="absolute inset-0 -rotate-90">
        <circle cx="26" cy="26" r={r} fill="none" stroke="#eaf1ff" strokeWidth="6" />
        <circle
          cx="26"
          cy="26"
          r={r}
          fill="none"
          stroke="#155dfc"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)}
        />
      </svg>
      <span aria-hidden="true" className="text-xs font-bold text-ink">
        {value}%
      </span>
    </span>
  );
}

export function SetupChecklist({
  title,
  subtitle,
  progressLabel,
  items,
  recommendedLabel,
  footer,
  fold,
}: {
  title: string;
  subtitle: string;
  progressLabel: string;
  items: {
    key: string;
    label: string;
    description: string;
    done: boolean;
    href: string;
    icon: LucideIcon;
    /** P1: false shows the "Recommended" tag; such a step does not count towards progress. */
    required?: boolean;
  }[];
  /** P1: the tag text for steps that are not required. */
  recommendedLabel?: string;
  /** P1: the card footer (the shop's Submit profile button). */
  footer?: React.ReactNode;
  /** Lets the partner fold the steps away (Show / Hide); `initialOpen` comes from fold-pref.ts. */
  fold?: { id: string; initialOpen: boolean; summary: string };
}) {
  const counted = items.filter((i) => i.required !== false);
  const done = counted.filter((i) => i.done).length;
  const pct = counted.length ? Math.round((done / counted.length) * 100) : 0;
  const section = (
    <section aria-labelledby="setup-title" className="panel bg-panel p-4 sm:p-5">
      <div className="flex items-center gap-4">
        <ProgressRing value={pct} label={progressLabel} />
        <div className="min-w-0 flex-1">
          <h2 id="setup-title" className="text-base font-semibold text-ink">
            {title}
          </h2>
          <p className="text-sm text-body">
            {fold ? <FoldText summary={fold.summary} subtitle={subtitle} /> : subtitle}
          </p>
        </div>
        {fold && <FoldButton label={title} className="shrink-0 self-start" />}
      </div>
      <Body fold={Boolean(fold)}>
        <ol className="mt-3 divide-y divide-line md:mt-4">
          {items.map((item, i) => {
            const Icon = item.icon;
            return (
              <li key={item.key}>
                <Link
                  href={item.href}
                  className="group flex min-h-14 items-center gap-3 rounded-lg py-2.5 focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                >
                  <span
                    aria-hidden="true"
                    className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-tint-blue-soft text-brand-blue ring-1 ring-line"
                  >
                    <Icon className="size-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-ink group-hover:text-brand-blue">
                      {i + 1}. {item.label}
                      {item.required === false && recommendedLabel && (
                        <span className="ml-2 inline-block rounded-full bg-page px-2 py-0.5 align-middle text-xs font-semibold text-body ring-1 ring-line">
                          {recommendedLabel}
                        </span>
                      )}
                    </span>
                    <span className="block text-[13px] text-body">{item.description}</span>
                    {/* Phones: the state sits under the step, so its words keep the full width. */}
                    <span className="mt-1 block sm:hidden">
                      <Status kind="checklist" value={item.done ? "done" : "needs_setup"} />
                    </span>
                  </span>
                  <span className="shrink-0 max-sm:hidden">
                    <Status kind="checklist" value={item.done ? "done" : "needs_setup"} />
                  </span>
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-body" />
                </Link>
              </li>
            );
          })}
        </ol>
      </Body>
      {/* BP0a T0 (F-1): the footer holds the next action (Submit profile), so folding never hides it. */}
      {footer && <div className="mt-3 border-t border-line pt-3 md:mt-4 md:pt-4">{footer}</div>}
    </section>
  );
  return fold ? (
    <Fold id={fold.id} initialOpen={fold.initialOpen}>
      {section}
    </Fold>
  ) : (
    section
  );
}

function Body({ fold, children }: { fold: boolean; children: React.ReactNode }) {
  return fold ? <FoldBody>{children}</FoldBody> : <>{children}</>;
}
