import { ShieldCheck } from "lucide-react";

/** Role chips: text plus an icon, never colour alone. */
export function RoleChips({
  roles,
  label,
}: {
  roles: { key: string; label: string }[];
  label?: string;
}) {
  if (roles.length === 0) return <span className="text-sm text-muted">—</span>;
  return (
    <ul aria-label={label} className="flex flex-wrap gap-1.5">
      {roles.map((role) => (
        <li
          key={role.key}
          className="inline-flex items-center gap-1 rounded-full border border-line bg-tint-blue px-2.5 py-0.5 text-xs font-semibold text-deep-blue"
        >
          <ShieldCheck aria-hidden="true" className="size-3.5" />
          {role.label}
        </li>
      ))}
    </ul>
  );
}
