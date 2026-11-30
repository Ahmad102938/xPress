import { describe, expect, it } from "vitest";
import { detailFixture } from "./detail.fixture";
import { parseApplicationDetail } from "./schema";

describe("parseApplicationDetail (A2 §8.5)", () => {
  it("accepts the specified payload", () => {
    expect(parseApplicationDetail(detailFixture)?.application.business_name).toBe("Alpha Pharma");
  });
  it.each(["pan", "gstin", "owner_user_id"])("rejects an application carrying %s", (key) => {
    expect(
      parseApplicationDetail({
        ...detailFixture,
        application: { ...detailFixture.application, [key]: "x" },
      }),
    ).toBeNull();
  });
  it("rejects an unknown top-level key", () => {
    expect(parseApplicationDetail({ ...detailFixture, storage_paths: [] })).toBeNull();
  });
});
