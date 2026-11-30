import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PRIVATE_BUCKETS,
  SIGNED_URL_TTL_SECONDS,
  createPartnerUploadUrl,
  createSignedFileUrl,
  readFileHead,
} from "./storage";

const path = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d.pdf";

function fakeClient(result: { data: { signedUrl: string } | null; error: unknown }) {
  const createSignedUrl = vi.fn(async () => result);
  const from = vi.fn(() => ({ createSignedUrl }));
  return { client: { storage: { from } }, from, createSignedUrl };
}

afterEach(() => vi.unstubAllGlobals());

describe("createSignedFileUrl", () => {
  it("lists exactly the partner documents bucket as private", () => {
    expect(PRIVATE_BUCKETS).toEqual(["partner-documents"]);
  });

  it("signs for 60 seconds with the caller's client", async () => {
    const { client, from, createSignedUrl } = fakeClient({
      data: { signedUrl: "https://signed" },
      error: null,
    });
    expect(
      await createSignedFileUrl(client, "records", path, { allowedBuckets: ["records"] }),
    ).toBe("https://signed");
    expect(from).toHaveBeenCalledWith("records");
    expect(createSignedUrl).toHaveBeenCalledWith(path, 60);
    expect(SIGNED_URL_TTL_SECONDS).toBe(60);
  });

  it("rejects a bucket that is not listed as private", async () => {
    const { client } = fakeClient({ data: null, error: null });
    await expect(
      createSignedFileUrl(client, "public-images", path, { allowedBuckets: ["records"] }),
    ).rejects.toThrow(/private bucket/);
  });

  it("rejects a path that is not <owner uuid>/<uuid>.<ext>", async () => {
    const { client } = fakeClient({ data: null, error: null });
    await expect(
      createSignedFileUrl(client, "records", "../other/file.pdf", { allowedBuckets: ["records"] }),
    ).rejects.toThrow(/Path/);
  });

  it("asks Storage for a download link when download is set", async () => {
    const { client, createSignedUrl } = fakeClient({
      data: { signedUrl: "https://dl" },
      error: null,
    });
    expect(
      await createSignedFileUrl(client, "records", path, {
        allowedBuckets: ["records"],
        download: true,
      }),
    ).toBe("https://dl");
    expect(createSignedUrl).toHaveBeenCalledWith(path, 60, { download: true });
  });

  it("returns null when signing fails", async () => {
    const { client } = fakeClient({ data: null, error: new Error("denied") });
    expect(
      await createSignedFileUrl(client, "records", path, { allowedBuckets: ["records"] }),
    ).toBeNull();
  });

  it("refuses to run in a browser", async () => {
    vi.stubGlobal("window", {});
    const { client } = fakeClient({ data: null, error: null });
    await expect(
      createSignedFileUrl(client, "records", path, { allowedBuckets: ["records"] }),
    ).rejects.toThrow(/server-only/);
  });
});

describe("createPartnerUploadUrl", () => {
  it("asks the caller's client for a signed upload link in partner-documents", async () => {
    const createSignedUploadUrl = vi.fn(async () => ({
      data: { signedUrl: "https://upload", token: "t", path },
      error: null,
    }));
    const from = vi.fn(() => ({ createSignedUploadUrl }));
    await expect(createPartnerUploadUrl({ storage: { from } }, path)).resolves.toEqual({
      signedUrl: "https://upload",
      token: "t",
      path,
    });
    expect(from).toHaveBeenCalledWith("partner-documents");
  });

  it("returns null when the insert policy refuses, and rejects bad paths", async () => {
    const from = vi.fn(() => ({
      createSignedUploadUrl: vi.fn(async () => ({ data: null, error: { message: "denied" } })),
    }));
    await expect(createPartnerUploadUrl({ storage: { from } }, path)).resolves.toBeNull();
    await expect(createPartnerUploadUrl({ storage: { from } }, "x/../y.pdf")).rejects.toThrow();
  });
});

describe("readFileHead", () => {
  it("fetches only the first bytes with a Range header", async () => {
    const { client } = fakeClient({ data: { signedUrl: "https://signed" }, error: null });
    const fetchImpl = vi.fn(
      async () =>
        new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2]), { status: 206 }),
    );
    const head = await readFileHead(
      client,
      "partner-documents",
      path,
      5,
      fetchImpl as unknown as typeof fetch,
    );
    expect(Array.from(head ?? [])).toEqual([0x25, 0x50, 0x44, 0x46, 0x2d]);
    expect(fetchImpl).toHaveBeenCalledWith("https://signed", {
      headers: { Range: "bytes=0-4" },
      cache: "no-store",
    });
  });

  it("returns null when signing or fetching fails", async () => {
    const { client } = fakeClient({ data: null, error: { message: "no" } });
    await expect(readFileHead(client, "partner-documents", path)).resolves.toBeNull();
    const ok = fakeClient({ data: { signedUrl: "https://signed" }, error: null });
    const failing = vi.fn(async () => new Response(null, { status: 403 }));
    await expect(
      readFileHead(ok.client, "partner-documents", path, 16, failing as unknown as typeof fetch),
    ).resolves.toBeNull();
  });
});
