import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSectionSaver } from "./use-section-saver";

const saveSection = vi.fn(async () => ({ ok: true as const }));
vi.mock("../actions", () => ({
  saveSection: (...args: unknown[]) => saveSection(...(args as [])),
}));

const APP = "00000000-0000-4000-8000-000000000001";

describe("useSectionSaver", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    saveSection.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it("a direct save cancels the debounced save for that section", async () => {
    const { result } = renderHook(() => useSectionSaver(APP, "shop"));
    act(() => result.current.saveSoon("business", { business_name: "A" }, () => undefined));
    await act(async () => {
      await result.current.saveNow("business", { business_name: "AB" });
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(saveSection).toHaveBeenCalledTimes(1);
  });

  it("a debounced save never fires after unmount (its action belongs to the page)", async () => {
    const { result, unmount } = renderHook(() => useSectionSaver(APP, "shop"));
    act(() => result.current.saveSoon("business", { business_name: "A" }, () => undefined));
    unmount();
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(saveSection).not.toHaveBeenCalled();
  });
});
