import { Building2, Layers, Video } from "lucide-react";
import { cn } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";

/**
 * Clinic context switcher for clinic-linked doctors (brief §5): All clinics / each clinic / Online.
 * Links with ?ctx=; the server validates the value against the view model (invalid → all). Display
 * filter only, never authorisation.
 */
export function ClinicContextSwitcher({
  label,
  basePath,
  current,
  options,
}: {
  label: string;
  basePath: string;
  current: string;
  options: { value: string; label: string; kind: "all" | "clinic" | "online" }[];
}) {
  return (
    <nav aria-label={label} className="-mx-1 max-w-full min-w-0 overflow-x-auto px-1 pb-1">
      <ul className="flex gap-1.5">
        {options.map((o) => {
          const Icon = o.kind === "all" ? Layers : o.kind === "online" ? Video : Building2;
          const active = o.value === current;
          return (
            <li key={o.value} className="shrink-0">
              <Link
                href={
                  o.value === "all" ? basePath : `${basePath}?ctx=${encodeURIComponent(o.value)}`
                }
                aria-current={active ? "page" : undefined}
                scroll={false}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold whitespace-nowrap focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
                  active
                    ? "bg-deep-blue text-white"
                    : "bg-panel text-ink ring-1 ring-line hover:bg-tint-blue",
                )}
              >
                <Icon aria-hidden="true" className="size-4" />
                {o.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Validates ?ctx= against the allowed values; anything else is "all". */
export function resolveContext(
  raw: string | string[] | undefined,
  allowed: readonly string[],
): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value && allowed.includes(value) ? value : "all";
}
