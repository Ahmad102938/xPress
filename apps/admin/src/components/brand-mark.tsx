import { cn, LogoMark } from "@acurexpress/ui";

/** The admin mark: the A-CureXpress symbol on a white tile. Decorative; the product name is text. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-white shadow-sm",
        className,
      )}
    >
      <LogoMark className="h-auto w-[82%]" />
    </span>
  );
}
