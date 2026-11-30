import { cn } from "@acurexpress/ui";
import { initials } from "@/lib/initials";

/** Initials in a circle. Decorative: the name is always shown or announced next to it. */
export function StaffAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-blue text-sm font-bold text-white",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
