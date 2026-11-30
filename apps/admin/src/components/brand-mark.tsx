import { ShieldPlus } from "lucide-react";
import { cn } from "@acurexpress/ui";

/** The admin mark: a white tile with the shield-plus glyph. Decorative; the product name is text. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-brand-blue shadow-sm",
        className,
      )}
    >
      <ShieldPlus className="size-[55%]" strokeWidth={2.25} />
    </span>
  );
}
