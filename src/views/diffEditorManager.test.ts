import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

const executed: unknown[][] = [];
const statusMessages: string[] = [];

installVscodeStub({
  commands: {
    executeCommand: async (...args: unknown[]) => {
      executed.push(args);
      return undefined;
    },
  },
  window: {
    setStatusBarMessage: (message: string) => {
      statusMessages.push(message);
      return { dispose: () => {} };
    },
  },
  l10n: { t: (message: string) => message },
});

interface FakeService {
  findFileRange: (hashes: string[], path: string) => Promise<unknown>;
  getCommitParents: (commit: string) => Promise<string[]>;
}

const defaultService: FakeService = {
  findFileRange: async () => undefined,
  getCommitParents: async () => ["parent1", "parent2"],
};

let DiffEditorManager: typeof import("./diffEditorManager.ts").DiffEditorManager;
before(async () => {
  ({ DiffEditorManager } = await import("./diffEditorManager.ts"));
});

function lastDiff() {
  const call = executed.at(-1);
  assert.equal(call?.[0], "vscode.diff");
  return {
    left: String(call?.[1]),
    right: String(call?.[2]),
    title: String(call?.[3]),
  };
}

describe("DiffEditorManager", () => {
  beforeEach(() => {
    executed.length = 0;
    statusMessages.length = 0;
  });

  it("tells the user to open a diff when there is no file list", async () => {
    const manager = new DiffEditorManager(defaultService as never);
    assert.equal(await manager.nextDiff(), false);
    assert.equal(await manager.prevDiff(), false);
    assert.equal(statusMessages.length, 2);
    assert.match(statusMessages[0] ?? "", /No file list available/);
  });

  it("opens a modified file against the parent commit", async () => {
    const manager = new DiffEditorManager(defaultService as never);
    await manager.openDiffEditor("abcdef1234", "src/a.ts", {
      status: "modified",
      oldPath: "src/a.ts",
      newPath: "src/a.ts",
    } as never);
    const diff = lastDiff();
    assert.match(diff.left, /git-brains:\/src\/a\.ts\?ref=parent1/);
    assert.match(diff.right, /git-brains:\/src\/a\.ts\?ref=abcdef1234/);
    assert.equal(diff.title, "a.ts (abcdef1)");
  });

  it("uses an empty side for added and deleted files", async () => {
    const manager = new DiffEditorManager(defaultService as never);
    await manager.openDiffEditor("abc", "new.ts", {
      status: "added",
      oldPath: "",
      newPath: "new.ts",
    } as never);
    let diff = lastDiff();
    assert.match(diff.left, /ref=empty/);
    assert.match(diff.right, /ref=abc/);

    await manager.openDiffEditor("abc", "gone.ts", {
      status: "deleted",
      oldPath: "gone.ts",
      newPath: "",
    } as never);
    diff = lastDiff();
    assert.match(diff.left, /ref=parent1/);
    assert.match(diff.right, /ref=empty/);
  });

  it("points a rename at both paths", async () => {
    const manager = new DiffEditorManager(defaultService as never);
    await manager.openDiffEditor("abc", "src/new.ts", {
      status: "renamed",
      oldPath: "src/old.ts",
      newPath: "src/new.ts",
    } as never);
    const diff = lastDiff();
    assert.match(diff.left, /src\/old\.ts\?ref=parent1/);
    assert.match(diff.right, /src\/new\.ts\?ref=abc/);
  });

  it("prefers an explicit base ref over the parent", async () => {
    const manager = new DiffEditorManager(defaultService as never);
    await manager.openDiffEditor(
      "abc",
      "a.ts",
      { status: "modified", oldPath: "a.ts", newPath: "a.ts" } as never,
      "main",
    );
    const diff = lastDiff();
    assert.match(diff.left, /ref=main/);
    assert.equal(diff.title, "a.ts (main..abc)");
  });

  it("walks the file list with next/prev and reports position", async () => {
    const manager = new DiffEditorManager(defaultService as never);
    manager.setDiffFileList(
      [
        { status: "modified", oldPath: "a.ts", newPath: "a.ts" } as never,
        { status: "modified", oldPath: "b.ts", newPath: "b.ts" } as never,
      ],
      "abc",
    );
    assert.equal(await manager.nextDiff(), true);
    assert.match(statusMessages.at(-1) ?? "", /File 1\/2: a\.ts/);
    assert.equal(await manager.nextDiff(), true);
    assert.match(statusMessages.at(-1) ?? "", /File 2\/2: b\.ts/);
    assert.equal(await manager.nextDiff(), true);
    assert.match(statusMessages.at(-1) ?? "", /File 2\/2: b\.ts/);
    assert.equal(await manager.prevDiff(), true);
    assert.match(statusMessages.at(-1) ?? "", /File 1\/2: a\.ts/);
    assert.equal(await manager.prevDiff(), true);
    assert.match(statusMessages.at(-1) ?? "", /File 1\/2: a\.ts/);
  });

  it("starts from the index set by setCurrentIndex", async () => {
    const manager = new DiffEditorManager(defaultService as never);
    manager.setDiffFileList(
      [
        { status: "modified", oldPath: "a.ts", newPath: "a.ts" } as never,
        { status: "modified", oldPath: "b.ts", newPath: "b.ts" } as never,
      ],
      "abc",
    );
    manager.setCurrentIndex(0);
    assert.equal(await manager.nextDiff(), true);
    assert.match(statusMessages.at(-1) ?? "", /File 2\/2: b\.ts/);
  });

  it("narrows a cherry-pick range to the newest touching commit", async () => {
    const service: FakeService = {
      findFileRange: async () => ({ oldest: "old", newest: "new" }),
      getCommitParents: async (commit) => (commit === "old" ? ["base"] : []),
    };
    const manager = new DiffEditorManager(service as never);
    await manager.openDiffEditor(
      "abc",
      "a.ts",
      { status: "modified", oldPath: "a.ts", newPath: "a.ts" } as never,
      undefined,
      ["c1", "c2"],
    );
    const diff = lastDiff();
    assert.match(diff.left, /ref=base/);
    assert.match(diff.right, /ref=new/);
    assert.equal(diff.title, "a.ts (2 commits)");
  });

  it("falls back to the commit parent when no range is found", async () => {
    const service: FakeService = {
      findFileRange: async () => undefined,
      getCommitParents: async () => ["fallback"],
    };
    const manager = new DiffEditorManager(service as never);
    await manager.openDiffEditor(
      "abc",
      "a.ts",
      { status: "modified", oldPath: "a.ts", newPath: "a.ts" } as never,
      undefined,
      ["c1", "c2"],
    );
    assert.match(lastDiff().left, /ref=fallback/);
  });

  it("uses the commit itself for a single cherry-pick hash", async () => {
    const manager = new DiffEditorManager(defaultService as never);
    await manager.openDiffEditor(
      "abc",
      "a.ts",
      { status: "modified", oldPath: "a.ts", newPath: "a.ts" } as never,
      undefined,
      ["c1"],
    );
    assert.match(lastDiff().left, /ref=parent1/);
  });
});
