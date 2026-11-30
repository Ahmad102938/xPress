/**
 * Signed URLs for private files (docs/specs/signed-in-home.md item 17, hard rule 9). They always use
 * the caller's own session client, so storage RLS decides access, and a read link lives for 60
 * seconds only. Server-only. Public buckets are never listed here.
 */

/** The partner documents bucket (docs/specs/partner-t4-documents.md §5.2). */
export const PARTNER_DOCUMENTS_BUCKET = "partner-documents";

/** Private buckets that may be signed; each is added by its own module's migration. */
export const PRIVATE_BUCKETS: readonly string[] = [PARTNER_DOCUMENTS_BUCKET];

export const SIGNED_URL_TTL_SECONDS = 60;

/** `<owner uuid>/<file uuid>.<ext>` (docs/SUPABASE.md §11). */
const PRIVATE_PATH =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,8}$/;

interface StorageClientLike {
  storage: {
    from(bucket: string): {
      createSignedUrl(
        path: string,
        expiresIn: number,
        options?: { download?: boolean },
      ): Promise<{ data: { signedUrl: string } | null; error: unknown }>;
    };
  };
}

export interface SignedFileUrlOptions {
  /** Storage sends `Content-Disposition: attachment`, so the browser downloads instead of rendering (A2 TD2). */
  download?: boolean;
  allowedBuckets?: readonly string[];
}

export async function createSignedFileUrl(
  client: StorageClientLike,
  bucket: string,
  path: string,
  options: SignedFileUrlOptions = {},
): Promise<string | null> {
  const allowedBuckets = options.allowedBuckets ?? PRIVATE_BUCKETS;
  if (typeof window !== "undefined") {
    throw new Error("createSignedFileUrl is server-only.");
  }
  if (!allowedBuckets.includes(bucket)) throw new Error("Bucket is not a known private bucket.");
  if (!PRIVATE_PATH.test(path)) throw new Error("Path must be <owner uuid>/<uuid>.<ext>.");
  try {
    const { data, error } = await client.storage
      .from(bucket)
      .createSignedUrl(
        path,
        SIGNED_URL_TTL_SECONDS,
        ...(options.download ? [{ download: true }] : []),
      );
    if (error || !data) return null;
    return data.signedUrl;
  } catch {
    return null;
  }
}

interface UploadClientLike {
  storage: {
    from(bucket: string): {
      createSignedUploadUrl(path: string): Promise<{
        data: { signedUrl: string; token: string; path: string } | null;
        error: unknown;
      }>;
    };
  };
}

/**
 * A signed upload link for a partner document the caller has just started
 * (start_partner_document). Uses the caller's client: the storage insert policy is checked now
 * (docs/specs/partner-t4-documents.md §3 a), and the link lasts 2 hours. Returns null on refusal.
 */
export async function createPartnerUploadUrl(
  client: UploadClientLike,
  path: string,
): Promise<{ signedUrl: string; token: string; path: string } | null> {
  if (typeof window !== "undefined") throw new Error("createPartnerUploadUrl is server-only.");
  if (!PRIVATE_PATH.test(path)) throw new Error("Path must be <owner uuid>/<uuid>.<ext>.");
  try {
    const { data, error } = await client.storage
      .from(PARTNER_DOCUMENTS_BUCKET)
      .createSignedUploadUrl(path);
    return error || !data ? null : data;
  } catch {
    return null;
  }
}

/**
 * The first `length` bytes of a private file, through a 60 s signed URL fetched with a Range
 * header (Step 0 j: Storage answers 206 with exactly those bytes). If a server ignores the range,
 * the body is cut to `length`. Used for the UX file-type check (§5.7) and the A2 staff file-type check (docs/specs/admin-a2-review-queues.md TD4). Null on any failure.
 */
export async function readFileHead(
  client: StorageClientLike,
  bucket: string,
  path: string,
  length = 16,
  fetchImpl: typeof fetch = fetch,
): Promise<Uint8Array | null> {
  const url = await createSignedFileUrl(client, bucket, path);
  if (!url) return null;
  try {
    const response = await fetchImpl(url, {
      headers: { Range: `bytes=0-${length - 1}` },
      cache: "no-store",
    });
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer()).slice(0, length);
  } catch {
    return null;
  }
}
