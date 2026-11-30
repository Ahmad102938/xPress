import { describe, expect, it } from "vitest";
import en from "@/i18n/messages/en.json";
import { REVIEW_ERROR_KEYS, toReviewError } from "./errors";

describe("toReviewError (A2 §8.10.1)", () => {
  it.each(REVIEW_ERROR_KEYS)("%s maps to itself and has English text", (key) => {
    expect(toReviewError({ message: key })).toBe(key);
    expect((en.review.errors as Record<string, string>)[key]?.trim()).toBeTruthy();
  });
  it.each([
    null,
    undefined,
    {},
    { message: "permission denied for function" },
    { message: "not_supported" },
  ])("anything else -> unavailable (%j)", (error) => {
    expect(toReviewError(error)).toBe("unavailable");
  });
});
