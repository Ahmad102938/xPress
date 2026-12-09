import { TriangleAlert } from "lucide-react";

/** Conflict warning (amber, icon and text). */
export function ConflictWarning({ title, body }: { title: string; body: string }) {
  return (
    <div
      role="note"
      className="mt-2 flex items-start gap-3 rounded-xl border border-[#f3d8a0] bg-warning-bg p-3 text-[#7c3d06]"
    >
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <div>
        <p className="font-semibold">{title}</p>
        <p className="text-sm">{body}</p>
      </div>
    </div>
  );
}
