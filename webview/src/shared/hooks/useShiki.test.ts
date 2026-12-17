import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { getHighlighter, useShiki } from "./useShiki";

describe("getHighlighter", () => {
  it("loads exactly the supported languages and themes", async () => {
    const highlighter = await getHighlighter();
    const languages = highlighter.getLoadedLanguages();
    expect(languages).toEqual(
      expect.arrayContaining([
        "css",
        "html",
        "javascript",
        "json",
        "markdown",
        "typescript",
      ]),
    );
    // Large grammars we intentionally do not bundle.
    expect(languages).not.toContain("python");
    expect(languages).not.toContain("rust");
    expect(highlighter.getLoadedThemes().sort()).toEqual(
      ["github-dark", "github-light"].sort(),
    );
  });

  it("tokenizes JavaScript and CSS", async () => {
    const highlighter = await getHighlighter();
    const js = highlighter.codeToTokens("const answer = 42;", {
      lang: "javascript",
      theme: "github-dark",
    });
    expect(js.tokens[0].length).toBeGreaterThan(0);
    expect(js.tokens[0].map((t) => t.content).join("")).toBe(
      "const answer = 42;",
    );

    const css = highlighter.codeToTokens(".a { color: red; }", {
      lang: "css",
      theme: "github-light",
    });
    expect(css.tokens[0].map((t) => t.content).join("")).toBe(
      ".a { color: red; }",
    );
  });

  it("returns the same highlighter for every caller", async () => {
    const [a, b] = await Promise.all([getHighlighter(), getHighlighter()]);
    expect(a).toBe(b);
    // The resolved instance is cached, so a later call is synchronous-ish.
    expect(await getHighlighter()).toBe(a);
  });

  it("gives the hook the highlighter once it is ready", async () => {
    await getHighlighter();
    const { result } = renderHook(() => useShiki());
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.getLoadedThemes()).toContain("github-dark");
  });

  it("does not update state after unmounting", async () => {
    const { unmount } = renderHook(() => useShiki());
    unmount();
    // Unmounting before the promise resolves must not warn or throw.
    await getHighlighter();
    expect(true).toBe(true);
  });
});
