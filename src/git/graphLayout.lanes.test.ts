import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { branchColorIndex, computeGraphLayout } from "./graphLayout.ts";
import type { CommitNode, LaneSnapshot } from "./types.ts";

function commit(
  hash: string,
  parents: string[],
  refs: CommitNode["refs"] = [],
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
    refs,
  };
}

const branch = (name: string): CommitNode["refs"][number] => ({
  type: "branch",
  name,
});

describe("computeGraphLayout lanes", () => {
  it("gives a root commit column 0 and ends its lane", () => {
    const layout = computeGraphLayout([commit("1", [])]);
    const lane = layout.graphData.lanes["1"];
    assert.equal(lane.column, 0);
    assert.deepEqual(lane.lines, []);
    // The lane is compacted away once the root has no parents.
    assert.deepEqual(layout.snapshot.activeLanes, []);
  });

  it("keeps a linear chain in the same column", () => {
    const layout = computeGraphLayout([
      commit("3", ["2"]),
      commit("2", ["1"]),
      commit("1", ["0"]),
    ]);
    for (const hash of ["3", "2", "1"]) {
      assert.equal(layout.graphData.lanes[hash].column, 0);
      assert.deepEqual(layout.graphData.lanes[hash].lines, [
        {
          fromColumn: 0,
          toColumn: 0,
          toCommit: hash === "3" ? "2" : hash === "2" ? "1" : "0",
          type: "straight",
        },
      ]);
    }
    assert.deepEqual(layout.snapshot.activeLanes, ["0"]);
  });

  it("forks a second parent into a new lane and merges it back", () => {
    // 4 is a merge of 3 (main line) and 2 (side branch); 2's parent is 1.
    const layout = computeGraphLayout([
      commit("4", ["3", "2"]),
      commit("3", ["1"]),
      commit("2", ["1"]),
      commit("1", []),
    ]);
    assert.equal(layout.graphData.lanes["4"].column, 0);
    assert.equal(layout.graphData.lanes["3"].column, 0);
    assert.equal(layout.graphData.lanes["2"].column, 1);
    // The fork line points right from column 0 to column 1.
    const fork = layout.graphData.lanes["4"].lines.find(
      (line) => line.toCommit === "2",
    );
    assert.deepEqual(fork, {
      fromColumn: 0,
      toColumn: 1,
      toCommit: "2",
      type: "fork-right",
    });
    // 2's parent 1 is already tracked in column 0, so it merges left.
    const merge = layout.graphData.lanes["2"].lines.find(
      (line) => line.toCommit === "1",
    );
    assert.deepEqual(merge, {
      fromColumn: 1,
      toColumn: 0,
      toCommit: "1",
      type: "merge-left",
    });
    // After the root, all lanes are empty and compacted away.
    assert.deepEqual(layout.snapshot.activeLanes, []);
  });

  it("draws a straight line when the first parent is already in the same lane", () => {
    const layout = computeGraphLayout([commit("2", ["1"]), commit("1", ["0"])]);
    assert.deepEqual(layout.graphData.lanes["2"].lines, [
      { fromColumn: 0, toColumn: 0, toCommit: "1", type: "straight" },
    ]);
  });

  it("merges into an existing lane when the first parent already lives elsewhere", () => {
    // 4's first parent 2 already has a lane at column 1 from commit 3's fork.
    const layout = computeGraphLayout([
      commit("5", ["4"]),
      commit("4", ["3", "2"]),
      commit("3", ["1"]),
      commit("2", ["1"]),
      commit("1", []),
    ]);
    assert.equal(layout.graphData.lanes["2"].column, 1);
    assert.equal(layout.graphData.lanes["1"].column, 0);
  });

  it("reuses a freed lane slot for the next branch", () => {
    const layout = computeGraphLayout([
      commit("a", ["b"]),
      commit("b", []),
      commit("c", ["d"]),
      commit("d", []),
    ]);
    assert.equal(layout.graphData.lanes["a"].column, 0);
    assert.equal(layout.graphData.lanes["c"].column, 0);
  });

  it("colors commits from their branch, then falls back to a rotating index", () => {
    const layout = computeGraphLayout([
      commit("2", ["1"], [branch("feature/x")]),
      commit("1", ["0"]),
      commit("0", []),
    ]);
    // The branch color is chosen once for the lane and inherited by the
    // commits that continue in it.
    assert.equal(
      layout.graphData.lanes["2"].color,
      branchColorIndex("feature/x"),
    );
    assert.equal(
      layout.graphData.lanes["1"].color,
      branchColorIndex("feature/x"),
    );
    assert.equal(layout.snapshot.nextColorIndex, 1);
  });

  it("uses the remote branch name when there is no local branch ref", () => {
    const layout = computeGraphLayout([
      commit("1", [], [{ type: "remote-branch", name: "origin/main" }]),
    ]);
    assert.ok(layout.graphData.lanes["1"].color >= 0);
    assert.ok(layout.graphData.lanes["1"].color < 8);
  });

  it("ignores tag and HEAD refs when picking a branch color", () => {
    const layout = computeGraphLayout([
      commit(
        "1",
        [],
        [
          { type: "tag", name: "v1" },
          { type: "HEAD", name: "HEAD" },
        ],
      ),
    ]);
    assert.equal(layout.graphData.lanes["1"].color, 0);
  });
});

describe("computeGraphLayout hidden parents", () => {
  it("breaks a line and ends the lane when the first parent is hidden", () => {
    const layout = computeGraphLayout([commit("2", ["1"])], undefined, true);
    assert.deepEqual(layout.graphData.lanes["2"].lines, [
      {
        fromColumn: 0,
        toColumn: 0,
        toCommit: "1",
        type: "straight",
        hiddenParent: true,
      },
    ]);
    assert.deepEqual(layout.snapshot.activeLanes, []);
  });

  it("records a hidden second parent without allocating a lane", () => {
    const layout = computeGraphLayout(
      [commit("3", ["2", "1"]), commit("2", [])],
      undefined,
      true,
    );
    const lines = layout.graphData.lanes["3"].lines;
    assert.deepEqual(lines[0], {
      fromColumn: 0,
      toColumn: 0,
      toCommit: "2",
      type: "straight",
    });
    assert.deepEqual(lines[1], {
      fromColumn: 0,
      toColumn: 0,
      toCommit: "1",
      type: "straight",
      hiddenParent: true,
    });
    assert.equal(layout.graphData.lanes["1"], undefined);
  });

  it("keeps lanes open when a parent is visible", () => {
    const layout = computeGraphLayout(
      [commit("2", ["1"]), commit("1", [])],
      undefined,
      true,
    );
    assert.deepEqual(layout.graphData.lanes["2"].lines, [
      { fromColumn: 0, toColumn: 0, toCommit: "1", type: "straight" },
    ]);
    assert.deepEqual(layout.snapshot.activeLanes, []);
  });
});

describe("computeGraphLayout snapshots", () => {
  it("continues lane state from a previous page", () => {
    const first = computeGraphLayout([commit("3", ["2"]), commit("2", ["1"])]);
    const second = computeGraphLayout([commit("1", [])], first.snapshot);
    assert.equal(second.graphData.lanes["1"].column, 0);
    assert.deepEqual(second.snapshot.activeLanes, []);
  });

  it("continues lane coloring from the snapshot's nextColorIndex", () => {
    const first = computeGraphLayout([commit("2", ["1"])]);
    // Page 2 continues lane 0 and forks a new lane for the second parent.
    const second = computeGraphLayout(
      [commit("1", ["0", "x"])],
      first.snapshot,
    );
    assert.equal(second.graphData.lanes["1"].color, 0);
    const fork = second.graphData.lanes["1"].lines.find(
      (line) => line.toCommit === "x",
    );
    assert.ok(fork);
    assert.equal(second.snapshot.laneColors[fork.toColumn], 1);
    assert.equal(second.snapshot.nextColorIndex, 2);
  });

  it("reads the legacy colorIndex field when nextColorIndex is absent", () => {
    const snapshot: LaneSnapshot = {
      activeLanes: [],
      laneColors: [],
      nextColorIndex: undefined as unknown as number,
      colorIndex: 5,
    };
    const layout = computeGraphLayout([commit("1", ["0"])], snapshot);
    assert.equal(layout.graphData.lanes["1"].color, 5);
    assert.equal(layout.snapshot.nextColorIndex, 6);
  });

  it("pads laneColors when the snapshot has more lanes than colors", () => {
    const snapshot: LaneSnapshot = {
      activeLanes: ["1", null],
      laneColors: [],
      nextColorIndex: 0,
    };
    const layout = computeGraphLayout([commit("1", ["0"])], snapshot);
    assert.equal(layout.graphData.lanes["1"].column, 0);
    // The trailing null lane is compacted away again.
    assert.equal(layout.snapshot.laneColors.length, 1);
  });

  it("does not mutate the snapshot it was given", () => {
    const snapshot: LaneSnapshot = {
      activeLanes: ["1"],
      laneColors: [3],
      nextColorIndex: 4,
    };
    computeGraphLayout([commit("1", ["0"])], snapshot);
    assert.deepEqual(snapshot, {
      activeLanes: ["1"],
      laneColors: [3],
      nextColorIndex: 4,
    });
  });

  it("returns an empty result for an empty commit list", () => {
    const layout = computeGraphLayout([]);
    assert.deepEqual(layout.graphData.commits, []);
    assert.deepEqual(layout.graphData.lanes, {});
    assert.deepEqual(layout.snapshot.activeLanes, []);
  });
});
