import { describe, expect, it } from "vitest";
import { calculateBlockLayout, parseMergeBlocks } from "./merge-logic";

describe("parseMergeBlocks", () => {
  it("returns a single equal block when all three sides are identical", () => {
    const blocks = parseMergeBlocks("a\nb\nc\n", "a\nb\nc\n", "a\nb\nc\n");
    expect(blocks).toHaveLength(1);
    expect(blocks[0].state).toBe("equal");
    expect(blocks[0].isResolved).toBe(true);
    expect(blocks[0].resultLines).toEqual(["a", "b", "c", ""]);
  });

  it("takes a left-only change as an already-resolved region", () => {
    const blocks = parseMergeBlocks("a\nb\nc\n", "a\nL\nc\n", "a\nb\nc\n");
    expect(blocks.every((b) => b.state === "equal")).toBe(true);
    expect(blocks.flatMap((b) => b.resultLines)).toEqual(["a", "L", "c", ""]);
    // The changed line is present on every side so the center column is correct.
    const changed = blocks.find((b) => b.resultLines.includes("L"));
    expect(changed?.leftLines).toEqual(["L"]);
    expect(changed?.rightLines).toEqual(["L"]);
    expect(changed?.baseLines).toEqual(["L"]);
  });

  it("takes a right-only change as an already-resolved region", () => {
    const blocks = parseMergeBlocks("a\nb\nc\n", "a\nb\nc\n", "a\nR\nc\n");
    expect(blocks.every((b) => b.state === "equal")).toBe(true);
    expect(blocks.flatMap((b) => b.resultLines)).toEqual(["a", "R", "c", ""]);
  });

  it("takes a one-sided deletion as an already-resolved region", () => {
    const blocks = parseMergeBlocks("a\nb\nc\n", "a\nc\n", "a\nb\nc\n");
    expect(blocks.every((b) => b.state === "equal")).toBe(true);
    expect(blocks.flatMap((b) => b.resultLines)).toEqual(["a", "c", ""]);
  });

  it("marks an identical change on both sides as modified_both", () => {
    const blocks = parseMergeBlocks("a\nb\nc\n", "a\nX\nc\n", "a\nX\nc\n");
    const modified = blocks.filter((b) => b.state !== "equal");
    expect(modified).toHaveLength(1);
    expect(modified[0].state).toBe("modified_both");
    expect(modified[0].isResolved).toBe(true);
    expect(modified[0].resultLines).toEqual(["X"]);
  });

  it("splits a conflicting region into equal and conflict sub-blocks", () => {
    const blocks = parseMergeBlocks("a\nb\nc\n", "a\nL\nc\n", "a\nR\nc\n");
    expect(blocks.map((b) => b.state)).toEqual(["equal", "conflict", "equal"]);

    const conflict = blocks[1];
    expect(conflict.isResolved).toBe(false);
    expect(conflict.leftLines).toEqual(["L"]);
    expect(conflict.rightLines).toEqual(["R"]);
    expect(conflict.baseLines).toEqual([]);
    expect(conflict.resultLines).toEqual([]);
    expect(conflict.leftAccepted).toBe(false);
    expect(conflict.rightAccepted).toBe(false);
    expect(conflict.leftSkipped).toBe(false);
    expect(conflict.rightSkipped).toBe(false);
  });

  it("keeps shared lines inside a conflict as equal sub-blocks", () => {
    // Both sides append different lines, but the first line is shared.
    const blocks = parseMergeBlocks(
      "base\n",
      "shared\nleft\n",
      "shared\nright\n",
    );
    const conflict = blocks.find((b) => b.state === "conflict");
    expect(conflict).toBeDefined();
    expect(conflict?.leftLines).toEqual(["left"]);
    expect(conflict?.rightLines).toEqual(["right"]);
    const shared = blocks.find(
      (b) => b.state === "equal" && b.leftLines.includes("shared"),
    );
    expect(shared).toBeDefined();
  });

  it("handles a pure addition on both sides as a conflict", () => {
    const blocks = parseMergeBlocks("a\n", "a\nL\n", "a\nR\n");
    const conflict = blocks.find((b) => b.state === "conflict");
    expect(conflict).toBeDefined();
    expect(conflict?.leftLines).toEqual(["L"]);
    expect(conflict?.rightLines).toEqual(["R"]);
  });

  it("produces unique block ids", () => {
    const blocks = parseMergeBlocks("a\nb\nc\n", "a\nL\nc\n", "a\nR\nc\n");
    const ids = blocks.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("returns blocks that cover every line of the merged files", () => {
    const blocks = parseMergeBlocks("a\nb\nc\n", "a\nL\nc\n", "a\nR\nc\n");
    const left = blocks.flatMap((b) => b.leftLines);
    const right = blocks.flatMap((b) => b.rightLines);
    expect(left).toEqual(["a", "L", "c", ""]);
    expect(right).toEqual(["a", "R", "c", ""]);
  });

  it("splits a one-sided addition into a conflict with an empty left", () => {
    const blocks = parseMergeBlocks("a\nb\n", "a\n", "a\nb\nc\n");
    const conflict = blocks.find((b) => b.state === "conflict");
    expect(conflict?.leftLines).toEqual([]);
    expect(conflict?.rightLines).toEqual(["b", "c"]);
  });

  it("splits a one-sided deletion into a conflict with an empty right", () => {
    const blocks = parseMergeBlocks("a\nb\n", "a\nb\nc\n", "a\n");
    const conflict = blocks.find((b) => b.state === "conflict");
    expect(conflict?.leftLines).toEqual(["b", "c"]);
    expect(conflict?.rightLines).toEqual([]);
  });

  it("handles empty inputs without throwing", () => {
    expect(parseMergeBlocks("", "", "")).toHaveLength(1);
    const blocks = parseMergeBlocks("", "left\n", "right\n");
    expect(blocks.some((b) => b.state === "conflict")).toBe(true);
  });
});

describe("calculateBlockLayout", () => {
  const block = (
    overrides: Partial<Parameters<typeof calculateBlockLayout>[0]>,
  ) => ({
    id: "block-test",
    state: "conflict" as const,
    baseLines: [],
    leftLines: [],
    rightLines: [],
    resultLines: [],
    isResolved: false,
    leftAccepted: false,
    rightAccepted: false,
    leftSkipped: false,
    rightSkipped: false,
    ...overrides,
  });

  it("pads the shorter columns to the tallest column", () => {
    const layout = calculateBlockLayout(
      block({
        leftLines: ["a"],
        rightLines: ["a", "b", "c"],
        resultLines: ["a", "b"],
      }),
    );
    expect(layout).toEqual({
      totalHeight: 3,
      leftPadding: 2,
      rightPadding: 0,
      centerPadding: 1,
    });
  });

  it("reports zero padding when every column has the same height", () => {
    const layout = calculateBlockLayout(
      block({
        leftLines: ["a", "b"],
        rightLines: ["a", "b"],
        resultLines: ["a", "b"],
      }),
    );
    expect(layout).toEqual({
      totalHeight: 2,
      leftPadding: 0,
      rightPadding: 0,
      centerPadding: 0,
    });
  });

  it("treats an empty block as zero height", () => {
    const layout = calculateBlockLayout(block({}));
    expect(layout).toEqual({
      totalHeight: 0,
      leftPadding: 0,
      rightPadding: 0,
      centerPadding: 0,
    });
  });
});
