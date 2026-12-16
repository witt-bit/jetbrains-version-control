import { beforeEach, describe, expect, it } from "vitest";
import type { MergeBlock } from "../models/merge";
import { useMergeStore } from "./merge-store";

function block(overrides: Partial<MergeBlock> = {}): MergeBlock {
  return {
    id: "b1",
    state: "conflict",
    baseLines: ["base"],
    leftLines: ["left"],
    rightLines: ["right"],
    resultLines: [],
    isResolved: false,
    leftAccepted: false,
    rightAccepted: false,
    leftSkipped: false,
    rightSkipped: false,
    ...overrides,
  };
}

function reset(blocks: MergeBlock[]) {
  useMergeStore.getState().setBlocks(blocks);
}

const state = () => useMergeStore.getState();

describe("merge store", () => {
  beforeEach(() => {
    reset([]);
  });

  it("copies the initial blocks and starts clean", () => {
    const input = [block({ id: "b1" }), block({ id: "b2", state: "equal" })];
    state().setBlocks(input, "typescript");
    expect(state().language).toBe("typescript");
    expect(state().isDirty).toBe(false);
    expect(state().initialBlocks).toHaveLength(2);
    // The initial snapshot must not share objects with the live blocks.
    expect(state().initialBlocks[0]).not.toBe(state().blocks[0]);
  });

  it("defaults the language to plaintext", () => {
    state().setBlocks([block()]);
    expect(state().language).toBe("plaintext");
  });

  it("accepting the left side resolves the block and takes the left lines", () => {
    reset([block()]);
    state().acceptLeft("b1");
    const b = state().blocks[0];
    expect(b.leftAccepted).toBe(true);
    expect(b.rightAccepted).toBe(false);
    expect(b.leftSkipped).toBe(false);
    expect(b.rightSkipped).toBe(true);
    expect(b.isResolved).toBe(true);
    expect(b.resultLines).toEqual(["left"]);
    expect(state().isDirty).toBe(true);
  });

  it("accepting the right side resolves the block and takes the right lines", () => {
    reset([block()]);
    state().acceptRight("b1");
    const b = state().blocks[0];
    expect(b.rightAccepted).toBe(true);
    expect(b.leftSkipped).toBe(true);
    expect(b.isResolved).toBe(true);
    expect(b.resultLines).toEqual(["right"]);
    expect(state().isDirty).toBe(true);
  });

  it("accepting both sides concatenates left then right", () => {
    reset([block()]);
    state().acceptLeft("b1");
    state().acceptRight("b1");
    const b = state().blocks[0];
    expect(b.resultLines).toEqual(["left", "right"]);
    expect(b.leftSkipped).toBe(false);
    expect(b.rightSkipped).toBe(false);
    expect(b.isResolved).toBe(true);
  });

  it("skipping both sides falls back to the base lines", () => {
    reset([block()]);
    state().skipLeft("b1");
    state().skipRight("b1");
    const b = state().blocks[0];
    expect(b.leftSkipped).toBe(true);
    expect(b.rightSkipped).toBe(true);
    expect(b.isResolved).toBe(true);
    expect(b.resultLines).toEqual(["base"]);
    expect(state().isDirty).toBe(true);
  });

  it("skipping only one side leaves the block unresolved", () => {
    reset([block()]);
    state().skipLeft("b1");
    expect(state().blocks[0].isResolved).toBe(false);
    expect(state().blocks[0].resultLines).toEqual(["base"]);
  });

  it("skip clears a previous accept on the same side", () => {
    reset([block()]);
    state().acceptLeft("b1");
    state().skipLeft("b1");
    const b = state().blocks[0];
    expect(b.leftAccepted).toBe(false);
    expect(b.leftSkipped).toBe(true);
  });

  it("undo clears the decision for one side and marks the block unresolved", () => {
    reset([block()]);
    state().acceptLeft("b1");
    state().undo("b1", "left");
    const b = state().blocks[0];
    expect(b.leftAccepted).toBe(false);
    expect(b.leftSkipped).toBe(false);
    expect(b.isResolved).toBe(false);
    expect(state().isDirty).toBe(false);
  });

  it("undo on an undecided side is a no-op", () => {
    reset([block()]);
    state().undo("b1", "right");
    expect(state().blocks[0]).toEqual(state().initialBlocks[0]);
    expect(state().isDirty).toBe(false);
  });

  it("undo after both sides accepted keeps the other side", () => {
    reset([block()]);
    state().acceptLeft("b1");
    state().acceptRight("b1");
    state().undo("b1", "right");
    const b = state().blocks[0];
    expect(b.leftAccepted).toBe(true);
    expect(b.rightAccepted).toBe(false);
    expect(b.resultLines).toEqual(["left"]);
    expect(b.isResolved).toBe(false);
  });

  it("acceptAllLeft only touches conflict blocks", () => {
    reset([
      block({ id: "b1" }),
      block({
        id: "b2",
        state: "equal",
        leftLines: ["same"],
        rightLines: ["same"],
      }),
      block({ id: "b3" }),
    ]);
    state().acceptAllLeft();
    const [b1, b2, b3] = state().blocks;
    expect(b1.leftAccepted).toBe(true);
    expect(b1.resultLines).toEqual(["left"]);
    expect(b3.leftAccepted).toBe(true);
    expect(b2).toEqual(state().initialBlocks[1]);
  });

  it("acceptAllRight only touches conflict blocks", () => {
    reset([block({ id: "b1" }), block({ id: "b2", state: "equal" })]);
    state().acceptAllRight();
    expect(state().blocks[0].resultLines).toEqual(["right"]);
    expect(state().blocks[1]).toEqual(state().initialBlocks[1]);
  });

  it("resetToInitial restores the snapshot and clears the dirty flag", () => {
    reset([block()]);
    state().acceptLeft("b1");
    expect(state().isDirty).toBe(true);
    state().resetToInitial();
    expect(state().isDirty).toBe(false);
    expect(state().blocks[0]).toEqual(state().initialBlocks[0]);
    // The restored blocks must be independent copies of the snapshot.
    expect(state().blocks[0]).not.toBe(state().initialBlocks[0]);
  });

  it("ignores ids that are not in the block list", () => {
    reset([block({ id: "b1" })]);
    state().acceptLeft("nope");
    expect(state().blocks[0]).toEqual(state().initialBlocks[0]);
    expect(state().isDirty).toBe(false);
  });
});
