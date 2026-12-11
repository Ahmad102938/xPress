/**
 * Loads the Google Maps JavaScript API once, on demand (docs/specs/listing-l1-public-directory.md §8).
 * Shared by the patient site (directory) and the admin app (pins): `@acurexpress/ui/maps`.
 * No npm dependency: a script element carrying the page nonce (directory pages get a nonce CSP with
 * strict-dynamic and the Maps hosts). Only the few API members we use are typed here. Resolves to null
 * when there is no browser key, the script fails, or it takes longer than 10 seconds: callers then show
 * "Map unavailable" and the list keeps working.
 */
export interface LatLng {
  lat: number;
  lng: number;
}
export interface GMap {
  fitBounds(bounds: GBounds, padding?: number): void;
  setCenter(center: LatLng): void;
  setZoom(zoom: number): void;
  panTo(center: LatLng): void;
  addListener(
    event: string,
    handler: (e: { latLng?: { lat(): number; lng(): number } }) => void,
  ): unknown;
}
export interface GBounds {
  extend(point: LatLng): void;
}
export interface GMarker {
  setMap(map: GMap | null): void;
  setDraggable(draggable: boolean): void;
  setOpacity(opacity: number): void;
  setZIndex(z: number): void;
  setPosition(point: LatLng): void;
  getPosition(): { lat(): number; lng(): number } | null | undefined;
  addListener(event: string, handler: () => void): unknown;
}
export interface MapsApi {
  Map: new (el: HTMLElement, options: Record<string, unknown>) => GMap;
  Marker: new (options: Record<string, unknown>) => GMarker;
  LatLngBounds: new () => GBounds;
}

interface GoogleGlobal {
  maps: { importLibrary(name: string): Promise<unknown> };
}
declare global {
  interface Window {
    google?: GoogleGlobal;
    __acxMapsReady?: () => void;
  }
}

let pending: Promise<MapsApi | null> | null = null;

async function libraries(google: GoogleGlobal): Promise<MapsApi | null> {
  try {
    const maps = (await google.maps.importLibrary("maps")) as Pick<MapsApi, "Map">;
    const marker = (await google.maps.importLibrary("marker")) as Pick<MapsApi, "Marker">;
    const core = (await google.maps.importLibrary("core")) as Pick<MapsApi, "LatLngBounds">;
    return maps.Map && marker.Marker && core.LatLngBounds
      ? { Map: maps.Map, Marker: marker.Marker, LatLngBounds: core.LatLngBounds }
      : null;
  } catch {
    return null;
  }
}

/** `key` is the app's browser key (NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY); empty means "no map". */
export function loadMaps(options: {
  key: string | undefined;
  nonce?: string | undefined;
  language: string;
}): Promise<MapsApi | null> {
  const key = options.key?.trim();
  if (!key || typeof window === "undefined") return Promise.resolve(null);
  if (window.google?.maps) return libraries(window.google);
  if (pending) return pending;
  pending = new Promise<MapsApi | null>((resolve) => {
    const timer = window.setTimeout(() => finish(null), 10_000);
    function finish(value: MapsApi | null) {
      window.clearTimeout(timer);
      if (!value) pending = null;
      resolve(value);
    }
    window.__acxMapsReady = () => {
      if (window.google) void libraries(window.google).then(finish);
      else finish(null);
    };
    const script = document.createElement("script");
    const params = new URLSearchParams({
      key,
      v: "weekly",
      loading: "async",
      libraries: "marker",
      language: options.language === "hi" ? "hi" : "en",
      region: "IN",
      callback: "__acxMapsReady",
    });
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
    script.async = true;
    if (options.nonce) script.nonce = options.nonce;
    script.onerror = () => finish(null);
    document.head.appendChild(script);
  });
  return pending;
}
