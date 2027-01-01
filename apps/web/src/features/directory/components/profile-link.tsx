import type { ReactNode } from "react";
import { cn } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { profileHref } from "../links";

/**
 * A doctor's or clinic's name that opens its public page, wherever the name appears. A reference that can never be a page
 * (sample data, an older row) leaves plain text. `stretched` makes the nearest `relative` parent the whole target.
 */
export function ProfileLink({
  type,
  reference,
  stretched = false,
  className,
  children,
}: {
  type: "clinic" | "doctor";
  reference: string | null | undefined;
  stretched?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const href = profileHref(type, reference);
  if (!href) return <>{children}</>;
  return (
    <Link
      href={href}
      className={cn(
        "rounded-sm underline-offset-4 hover:text-brand-blue hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
        stretched && "after:absolute after:inset-0 after:rounded-lg",
        className,
      )}
    >
      {children}
    </Link>
  );
}
