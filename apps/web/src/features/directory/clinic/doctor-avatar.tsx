import { ProfileAvatar } from "@/features/profiles/components/profile-avatar";

/** The initials of a doctor's name without a leading "Dr". Decorative: the name always stands beside it. */
export function DoctorAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden="true" className="shrink-0">
      <ProfileAvatar name={name.replace(/^\s*dr\.?\s+/i, "") || name} className={className} />
    </span>
  );
}
