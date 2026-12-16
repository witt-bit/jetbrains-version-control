import { describe, expect, it } from "vitest";
import { calculateInlineDiffs } from "./inline-diff";

/**
 * The renderer skips `removed` tokens (they are not present in the side being
 * rendered), so the visible text of each line is the non-removed tokens joined.
 */
function visibleLines(base: string, compare: string): string[] {
  return calculateInlineDiffs(base, compare).map((line) =>
    line
      .filter((token) => !token.removed)
      .map((token) => token.value)
      .join(""),
  );
}

describe("calculateInlineDiffs", () => {
  it("returns a single unchanged token for identical text", () => {
    const diffs = calculateInlineDiffs("hello world", "hello world");
    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toEqual([
      { value: "hello world", added: false, removed: false },
    ]);
  });

  it("marks an inserted word as added", () => {
    const diffs = calculateInlineDiffs("hello world", "hello brave world");
    const tokens = diffs[0];
    expect(visibleLines("hello world", "hello brave world")).toEqual([
      "hello brave world",
    ]);
    expect(
      tokens.some((t) => t.added === true && t.value.includes("brave")),
    ).toBe(true);
  });

  it("marks a removed word as removed and hides it from the rendered line", () => {
    const diffs = calculateInlineDiffs("hello brave world", "hello world");
    const tokens = diffs[0];
    expect(
      tokens.some((t) => t.removed === true && t.value.includes("brave")),
    ).toBe(true);
    expect(visibleLines("hello brave world", "hello world")).toEqual([
      "hello world",
    ]);
  });

  it("keeps tokens aligned per line when the text spans several lines", () => {
    const diffs = calculateInlineDiffs("a\nb\nc", "a\nB\nc");
    expect(diffs).toHaveLength(3);
    expect(diffs[1].some((t) => t.removed === true)).toBe(true);
    expect(diffs[1].some((t) => t.added === true)).toBe(true);
    expect(visibleLines("a\nb\nc", "a\nB\nc")).toEqual(["a", "B", "c"]);
  });

  it("creates an empty line array for a line with no tokens", () => {
    const diffs = calculateInlineDiffs("a\n\nb", "a\n\nb");
    expect(diffs).toHaveLength(3);
    expect(diffs[1]).toEqual([]);
  });

  it("returns an empty line array for two empty inputs", () => {
    const diffs = calculateInlineDiffs("", "");
    expect(diffs).toEqual([[]]);
  });

  it("handles a pure addition from an empty base", () => {
    const diffs = calculateInlineDiffs("", "added");
    expect(diffs[0].some((t) => t.added === true)).toBe(true);
    expect(visibleLines("", "added")).toEqual(["added"]);
  });

  it("handles a pure removal down to an empty comparison", () => {
    const diffs = calculateInlineDiffs("gone", "");
    expect(diffs[0].some((t) => t.removed === true)).toBe(true);
    expect(visibleLines("gone", "")).toEqual([""]);
  });

  it("does not lose characters when a whole line is replaced", () => {
    const diffs = calculateInlineDiffs("alpha beta", "gamma delta");
    const text = diffs
      .flat()
      .filter((t) => !t.removed)
      .map((t) => t.value)
      .join("");
    expect(text).toContain("gamma");
    expect(text).toContain("delta");
  });

  it("always reproduces the compare text exactly on every line", () => {
    const cases: Array<[string, string]> = [
      ["one two three", "one 2 three"],
      ["a\nb\nc\nd", "a\nB\nc\nd\ne"],
      ["line1\nline2", "line1"],
      ["x", "x y z"],
    ];
    for (const [base, compare] of cases) {
      const expected = compare.split("\n");
      // A trailing empty line can appear when the last compare line was
      // removed; the renderer only reads the lines the block actually has.
      expect(visibleLines(base, compare).slice(0, expected.length)).toEqual(
        expected,
      );
    }
  });
});
