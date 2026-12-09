import { cache } from "react";

/**
 * Where the data of this request came from (docs/specs/shop-partner-p1.md §14.1): the composite source
 * records "real", "sample" or "empty" per call, and PortalPage reads it to decide whether a real shop
 * page needs the sample strip. One recorder per request (react.cache), so no second routing table.
 */
export type DataSource = "real" | "sample" | "empty";

const recorder = cache((): { sources: Set<DataSource> } => ({ sources: new Set() }));

export function recordSource(source: DataSource): void {
  recorder().sources.add(source);
}

export function usedSampleData(): boolean {
  return recorder().sources.has("sample");
}
