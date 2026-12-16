import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import type { RepoEntry } from "./decorations/gutterMarkers.ts";
import { installVscodeStub } from "./test/vscodeStub.ts";

interface Item {
  text?: string;
  tooltip?: unknown;
  command?: string;
  shown: boolean;
  disposed: boolean;
}

const items: Item[] = [];
const commands = new Map<string, (...args: unknown[]) => unknown>();
const executed: string[] = [];

function makeItem(): Item & Record<string, unknown> {
  const item: Item & Record<string, unknown> = {
    shown: false,
    disposed: false,
    show() {
      this.shown = true;
    },
    hide() {
      this.shown = false;
    },
    dispose() {
      this.disposed = true;
    },
  };
  items.push(item);
  return item;
}

const stub = installVscodeStub({
  window: {
    createStatusBarItem: () => makeItem(),
    activeTextEditor: undefined,
    showErrorMessage: async () => undefined,
  },
  commands: {
    registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
      commands.set(id, handler);
      return { dispose: () => {} };
    },
    executeCommand: async (id: string) => {
      executed.push(id);
      return undefined;
    },
  },
});

let StatusBarController: typeof import("./statusBar.ts").StatusBarController;
before(async () => {
  ({ StatusBarController } = await import("./statusBar.ts"));
});

const service = (
  branch: string | null,
  branches: Array<{
    name: string;
    isCurrent: boolean;
    ahead?: number;
    behind?: number;
  }> = [],
) =>
  ({
    getCurrentBranch: async () => branch,
    headCommit: async () => "abcdef1234567890",
    getBranches: async () =>
      branches.map((b) => ({ isRemote: false, ahead: 0, behind: 0, ...b })),
  }) as unknown as RepoEntry["service"];

function repo(
  root: string,
  branch: string | null,
  branches: Array<{
    name: string;
    isCurrent: boolean;
    ahead?: number;
    behind?: number;
  }> = [],
): RepoEntry {
  return { root, service: service(branch, branches) };
}

function makeController(isPanelVisible = () => false) {
  const controller = new StatusBarController(isPanelVisible);
  const [branchItem, logoItem] = items.slice(-2);
  return { controller, branchItem, logoItem };
}

describe("StatusBarController", () => {
  beforeEach(() => {
    items.length = 0;
    executed.length = 0;
  });

  it("registers the menu and open-panel commands", () => {
    makeController();
    assert.ok(commands.has("git-brains.status.menu"));
    assert.ok(commands.has("git-brains.status.openPanel"));
  });

  it("hides both items when there is no repository", async () => {
    const { controller, branchItem, logoItem } = makeController();
    await controller.refresh();
    assert.equal(branchItem.shown, false);
    assert.equal(logoItem.shown, false);
  });

  it("shows the branch and the ahead/behind counts", async () => {
    const { controller, branchItem } = makeController();
    controller.setRepos([
      repo("/repo", "main", [
        { name: "main", isCurrent: true, ahead: 2, behind: 1 },
      ]),
    ]);
    await controller.refresh();
    assert.equal(branchItem.text, "$(git-branch) main ↑2 ↓1");
    assert.equal(branchItem.shown, true);
  });

  it("shows detached HEAD when there is no branch but a commit exists", async () => {
    const { controller, branchItem } = makeController();
    controller.setRepos([repo("/repo", null)]);
    await controller.refresh();
    assert.equal(branchItem.text, "$(git-commit) detached HEAD");
    assert.equal(branchItem.shown, true);
  });

  it("hides when there is neither a branch nor a commit", async () => {
    const { controller, branchItem } = makeController();
    controller.setRepos([
      {
        root: "/repo",
        service: {
          getCurrentBranch: async () => null,
          headCommit: async () => null,
        } as unknown as RepoEntry["service"],
      },
    ]);
    await controller.refresh();
    assert.equal(branchItem.shown, false);
  });

  it("picks the repository whose root is the longest prefix of the editor", async () => {
    const { controller, branchItem } = makeController();
    controller.setRepos([repo("/repo", "outer"), repo("/repo/sub", "inner")]);
    (stub as Record<string, unknown>).window = {
      createStatusBarItem: () => makeItem(),
      activeTextEditor: { document: { uri: { fsPath: "/repo/sub/a.ts" } } },
    };
    await controller.refresh();
    assert.equal(branchItem.text, "$(git-branch) inner");
  });

  it("falls back to the first repository when the editor is outside them", async () => {
    const { controller, branchItem } = makeController();
    controller.setRepos([repo("/repo", "first"), repo("/other", "second")]);
    (stub as Record<string, unknown>).window = {
      createStatusBarItem: () => makeItem(),
      activeTextEditor: { document: { uri: { fsPath: "/elsewhere/a.ts" } } },
    };
    await controller.refresh();
    assert.equal(branchItem.text, "$(git-branch) first");
  });

  it("opens the panel container when the panel is hidden", async () => {
    makeController(() => false);
    await commands.get("git-brains.status.openPanel")?.();
    assert.deepEqual(executed, ["workbench.view.extension.git-brains-panel"]);
  });

  it("closes the panel part when the panel is visible", async () => {
    makeController(() => true);
    await commands.get("git-brains.status.openPanel")?.();
    assert.deepEqual(executed, ["workbench.action.closePanel"]);
  });

  it("falls back to the Git Log focus command when the container command fails", async () => {
    makeController(() => false);
    (stub as Record<string, unknown>).commands = {
      registerCommand: (
        id: string,
        handler: (...args: unknown[]) => unknown,
      ) => {
        commands.set(id, handler);
        return { dispose: () => {} };
      },
      executeCommand: async (id: string) => {
        executed.push(id);
        if (id === "workbench.view.extension.git-brains-panel") {
          throw new Error("container unavailable");
        }
        return undefined;
      },
    };
    await commands.get("git-brains.status.openPanel")?.();
    assert.deepEqual(executed, [
      "workbench.view.extension.git-brains-panel",
      "git-brains.gitLog.focus",
    ]);
  });
});
