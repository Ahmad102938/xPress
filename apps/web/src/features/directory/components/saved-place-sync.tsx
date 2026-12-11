"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { DEFAULT_LOCATION, useLocation } from "@/features/location/location-provider";

/**
 * A list page opened without a place uses the visitor's saved delivery location (on the device only,
 * docs/specs/listing-l1-public-directory.md §6.1): it replaces the URL once with that PIN or city.
 */
export function SavedPlaceSync() {
  const { location } = useLocation();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    const pin =
      location.pincode && /^[1-9][0-9]{5}$/.test(location.pincode) ? location.pincode : null;
    const city = location.city;
    if (pin === DEFAULT_LOCATION.pincode && location.source === "default") return;
    if (pin)
      router.replace(`${pathname}?pin=${pin}${city ? `&city=${encodeURIComponent(city)}` : ""}`);
    else if (city) router.replace(`${pathname}?city=${encodeURIComponent(city)}`);
  }, [location, pathname, router]);
  return null;
}
