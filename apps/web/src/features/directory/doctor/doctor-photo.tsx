"use client";

import { useState } from "react";
import { cn } from "@acurexpress/ui";
import { DoctorAvatar } from "../clinic/doctor-avatar";

/** The doctor's HCQ-approved photo from our own route, or the initials when there is none or it fails. */
export function DoctorPhoto({
  reference,
  photo,
  name,
  alt,
  className,
}: {
  reference: string;
  photo: string | null;
  name: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!photo || failed)
    return <DoctorAvatar name={name} className={cn("rounded-xl text-deep-blue", className)} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- our own small image route, already sized
    <img
      // It can fail before React is listening (the page comes from the server): look once it is.
      ref={(el) => {
        if (el?.complete && el.naturalWidth === 0) setFailed(true);
      }}
      src={`/api/directory/doctor-photo/${reference}?v=${photo}`}
      alt={alt}
      width={160}
      height={160}
      onError={() => setFailed(true)}
      className={cn("shrink-0 rounded-xl bg-tint-blue object-cover", className)}
    />
  );
}
