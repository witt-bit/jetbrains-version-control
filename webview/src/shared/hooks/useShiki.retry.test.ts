import { describe, expect, it, vi } from "vitest";

const createHighlighterCore = vi.fn();

vi.mock("shiki/core", () => ({
  createHighlighterCore: (...args: unknown[]) => createHighlighterCore(...args),
}));

describe("getHighlighter retry", () => {
  it("clears the pending promise after a failure and retries", async () => {
    vi.resetModules();
    createHighlighterCore.mockRejectedValueOnce(new Error("boom"));
    const fake = { getLoadedLanguages: () => [] };
    createHighlighterCore.mockResolvedValueOnce(fake);
    const { getHighlighter } = await import("./useShiki");

    await expect(getHighlighter()).rejects.toThrow("boom");
    expect(await getHighlighter()).toBe(fake);
    expect(createHighlighterCore).toHaveBeenCalledTimes(2);
    // Cached instance short-circuits without calling the factory again.
    expect(await getHighlighter()).toBe(fake);
    expect(createHighlighterCore).toHaveBeenCalledTimes(2);
  });
});
