import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { branchColorIndex, computeGraphLayout } from "./graphLayout.ts";
import type { CommitNode } from "./types.ts";

function commit(
  hash: string,
  parents: string[],
  branches: string[] = [],
): CommitNode {
  return {
    hash,
    shortHash: hash.slice(0, 7),
    parents,
    authorName: "a",
    authorEmail: "a@b",
    authorDate: "2026-01-01T00:00:00Z",
    subject: hash,
    body: "",
    refs: branches.map((name) => ({ type: "branch" as const, name })),
  };
}

describe("graphLayout branch colors", () => {
  it("gives a branch the same color regardless of lane order", () => {
    const a = computeGraphLayout([commit("1", ["0"], ["main"])]);
    const b = computeGraphLayout([commit("1", ["0"], ["main"])]);
    assert.equal(a.graphData.lanes["1"].color, b.graphData.lanes["1"].color);
    assert.equal(a.graphData.lanes["1"].color, branchColorIndex("main"));
  });

  it("gives different branches different colors when names differ", () => {
    const layout = computeGraphLayout([
      commit("2", ["1"], ["feature/x"]),
      commit("1", ["0"], ["main"]),
    ]);
    assert.equal(
      layout.graphData.lanes["2"].color,
      branchColorIndex("feature/x"),
    );
    assert.equal(layout.graphData.lanes["1"].color, branchColorIndex("main"));
  });

  it("falls back to lane allocation for commits without a branch", () => {
    const layout = computeGraphLayout([commit("1", ["0"])]);
    assert.equal(layout.graphData.lanes["1"].color, 0);
  });
});
