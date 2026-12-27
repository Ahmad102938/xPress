/**
 * C11 (docs/specs/clinic-c11-tags-and-photos.md §6.2): one run of the clinic photo purge. Pure: the database and
 * storage calls come in as arguments, so tests run this code. Claims a batch under a database lease, deletes those
 * objects, then completes each photo. Any failure leaves the rest leased; the lease expires and a later run retries.
 */
export interface PhotoPurgeDeps {
  claim: (limit: number) => Promise<{ photoId: string; path: string }[]>;
  remove: (paths: string[]) => Promise<void>;
  complete: (photoId: string) => Promise<void>;
}

export const PURGE_BATCH = 50;
export const PURGE_MAX_BATCHES = 4;

export async function runPhotoPurge(
  deps: PhotoPurgeDeps,
): Promise<{ purged: number; failed: number }> {
  let purged = 0;
  let failed = 0;
  for (let batch = 0; batch < PURGE_MAX_BATCHES; batch += 1) {
    const rows = await deps.claim(PURGE_BATCH);
    if (rows.length === 0) break;
    try {
      await deps.remove(rows.map((r) => r.path));
    } catch {
      failed += rows.length;
      break;
    }
    for (const row of rows) {
      try {
        await deps.complete(row.photoId);
        purged += 1;
      } catch {
        failed += 1;
      }
    }
    if (rows.length < PURGE_BATCH) break;
  }
  return { purged, failed };
}
