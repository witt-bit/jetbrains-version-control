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

interface Pick<T = Record<string, unknown>> {
  title: string;
  placeholder: string;
  items: T[];
  selectedItems: T[];
  shown: boolean;
  hidden: boolean;
  disposed: boolean;
  show(): void;
  hide(): void;
  dispose(): void;
  onDidAccept(cb: () => void): void;
  onDidHide(cb: () => void): void;
  /** Test-only: select an item by id (or nothing) and fire accept. */
  accept(id?: string): void;
}

/** A QuickPick whose accept/hide handlers the test drives by hand. */
function makeQuickPick<T = Record<string, unknown>>(): Pick<T> {
  const accept: Array<() => void> = [];
  const hide: Array<() => void> = [];
  const pick: Pick<T> = {
    title: "",
    placeholder: "",
    items: [],
    selectedItems: [],
    shown: false,
    hidden: false,
    disposed: false,
    show() {
      this.shown = true;
    },
    hide() {
      this.hidden = true;
      for (const cb of hide) cb();
    },
    dispose() {
      this.disposed = true;
    },
    onDidAccept(cb) {
      accept.push(cb);
    },
    onDidHide(cb) {
      hide.push(cb);
    },
    accept(id?: string) {
      const match = id
        ? pick.items.find((i) => (i as { id?: string }).id === id)
        : undefined;
      pick.selectedItems = match ? [match] : [];
      for (const cb of accept) cb();
    },
  };
  return pick;
}

const baseWindow = {
  createStatusBarItem: () => makeItem(),
  activeTextEditor: undefined,
  showErrorMessage: async () => undefined,
};

describe("StatusBarController menu and branch actions", () => {
  beforeEach(() => {
    items.length = 0;
    executed.length = 0;
    errors.length = 0;
    (stub as Record<string, unknown>).window = { ...baseWindow };
  });

  const errors: string[] = [];

  it("shows the action menu with every entry", async () => {
    const pick = makeQuickPick();
    let menu: Pick | undefined;
    (stub as Record<string, unknown>).window = {
      ...baseWindow,
      createQuickPick: () => {
        menu = pick;
        return pick;
      },
    };
    const { controller } = makeController();
    controller.setRepos([repo("/repo", "main")]);
    await commands.get("git-brains.status.menu")?.();

    assert.equal(menu?.title, "JetBrains Git Control — main");
    assert.deepEqual(
      pick.items.map((i) => (i as { id: string }).id),
      ["update", "commit", "push", "newBranch", "switch", "log"],
    );
  });

  it("opens the Commit, Push and Git Log commands from the menu", async () => {
    for (const [id, command] of [
      ["commit", "git-brains.commitPanel.focus"],
      ["push", "git-brains.openPushPanel"],
      ["log", "git-brains.gitLog.focus"],
    ] as const) {
      executed.length = 0;
      const pick = makeQuickPick();
      (stub as Record<string, unknown>).window = {
        ...baseWindow,
        createQuickPick: () => pick,
      };
      const { controller } = makeController();
      controller.setRepos([repo("/repo", "main")]);
      await commands.get("git-brains.status.menu")?.();
      pick.accept(id);
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.deepEqual(executed, [command], id);
    }
  });

  it("fetches and pulls on Update Project", async () => {
    const calls: string[] = [];
    const pick = makeQuickPick();
    (stub as Record<string, unknown>).window = {
      ...baseWindow,
      createQuickPick: () => pick,
      withProgress: async (_options: unknown, task: () => unknown) => task(),
    };
    const entry = {
      root: "/repo",
      service: {
        getCurrentBranch: async () => "main",
        headCommit: async () => "abc",
        getBranches: async () => [],
        fetch: async () => {
          calls.push("fetch");
        },
        pull: async () => {
          calls.push("pull");
        },
      },
    } as unknown as RepoEntry;
    const { controller } = makeController();
    controller.setRepos([entry]);
    await commands.get("git-brains.status.menu")?.();
    pick.accept("update");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(calls, ["fetch", "pull"]);
  });

  it("creates and checks out a new branch", async () => {
    const calls: string[] = [];
    const pick = makeQuickPick();
    (stub as Record<string, unknown>).window = {
      ...baseWindow,
      createQuickPick: () => pick,
      showInputBox: async () => "  feature/new  ",
    };
    const entry = {
      root: "/repo",
      service: {
        getCurrentBranch: async () => "main",
        headCommit: async () => "abc",
        getBranches: async () => [],
        createBranch: async (name: string, start: string) => {
          calls.push(`create ${name} ${start}`);
        },
        checkout: async (name: string) => {
          calls.push(`checkout ${name}`);
        },
      },
    } as unknown as RepoEntry;
    const { controller } = makeController();
    controller.setRepos([entry]);
    await commands.get("git-brains.status.menu")?.();
    pick.accept("newBranch");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(calls, [
      "create feature/new HEAD",
      "checkout feature/new",
    ]);
  });

  it("reports a branch that could not be created", async () => {
    const pick = makeQuickPick();
    (stub as Record<string, unknown>).window = {
      ...baseWindow,
      createQuickPick: () => pick,
      showInputBox: async () => "broken",
      showErrorMessage: async (message: string) => {
        errors.push(message);
      },
    };
    const entry = {
      root: "/repo",
      service: {
        getCurrentBranch: async () => "main",
        headCommit: async () => "abc",
        getBranches: async () => [],
        createBranch: async () => {
          throw new Error("invalid ref");
        },
      },
    } as unknown as RepoEntry;
    const { controller } = makeController();
    controller.setRepos([entry]);
    await commands.get("git-brains.status.menu")?.();
    pick.accept("newBranch");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(errors, ["Could not create branch: invalid ref"]);
  });

  it("switches to the picked branch and ignores the current one", async () => {
    const calls: string[] = [];
    const menuPick = makeQuickPick();
    const switchPick = makeQuickPick();
    const picks = [menuPick, switchPick];
    (stub as Record<string, unknown>).window = {
      ...baseWindow,
      createQuickPick: () => picks.shift() ?? makeQuickPick(),
    };
    const entry = {
      root: "/repo",
      service: {
        getCurrentBranch: async () => "main",
        headCommit: async () => "abc",
        getBranches: async () => [
          {
            name: "main",
            isCurrent: true,
            isRemote: false,
            ahead: 0,
            behind: 0,
          },
          {
            name: "dev",
            isCurrent: false,
            isRemote: false,
            ahead: 0,
            behind: 0,
          },
          {
            name: "origin/x",
            isRemote: true,
            isCurrent: false,
            ahead: 0,
            behind: 0,
          },
        ],
        checkout: async (name: string) => {
          calls.push(name);
        },
      },
    } as unknown as RepoEntry;
    const { controller } = makeController();
    controller.setRepos([entry]);
    await commands.get("git-brains.status.menu")?.();
    // The menu's Switch entry asks for a second quick pick.
    menuPick.accept("switch");
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(switchPick.title, "Switch Branch");
    assert.equal(switchPick.items.length, 3);

    switchPick.accept("main");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(calls, []);

    switchPick.accept("dev");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(calls, ["dev"]);
  });

  it("asks before checking out a remote branch", async () => {
    const calls: string[] = [];
    const menuPick = makeQuickPick();
    const switchPick = makeQuickPick();
    const picks = [menuPick, switchPick];
    const warnings: string[] = [];
    let answered: string | undefined;
    (stub as Record<string, unknown>).window = {
      ...baseWindow,
      createQuickPick: () => picks.shift() ?? makeQuickPick(),
      showWarningMessage: async (message: string, ...actions: string[]) => {
        warnings.push(message);
        return answered ?? actions[1];
      },
    };
    const entry = {
      root: "/repo",
      service: {
        getCurrentBranch: async () => "main",
        headCommit: async () => "abc",
        getBranches: async () => [
          {
            name: "main",
            isCurrent: true,
            isRemote: false,
            ahead: 0,
            behind: 0,
          },
          {
            name: "origin/x",
            isRemote: true,
            isCurrent: false,
            ahead: 0,
            behind: 0,
          },
        ],
        checkout: async (name: string) => {
          calls.push(name);
        },
      },
    } as unknown as RepoEntry;
    const { controller } = makeController();
    controller.setRepos([entry]);
    await commands.get("git-brains.status.menu")?.();
    menuPick.accept("switch");
    await new Promise((resolve) => setTimeout(resolve, 0));

    switchPick.accept("origin/x");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(warnings.length, 1);
    assert.deepEqual(calls, []);

    answered = "Checkout";
    switchPick.accept("origin/x");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(calls, ["origin/x"]);
  });

  it("reports a branch list that could not be read", async () => {
    const menuPick = makeQuickPick();
    (stub as Record<string, unknown>).window = {
      ...baseWindow,
      createQuickPick: () => menuPick,
      showErrorMessage: async (message: string) => {
        errors.push(message);
      },
    };
    const entry = {
      root: "/repo",
      service: {
        getCurrentBranch: async () => "main",
        headCommit: async () => "abc",
        getBranches: async () => {
          throw new Error("git exploded");
        },
      },
    } as unknown as RepoEntry;
    const { controller } = makeController();
    controller.setRepos([entry]);
    await commands.get("git-brains.status.menu")?.();
    menuPick.accept("switch");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(errors, ["Could not list branches: git exploded"]);
  });

  it("points at index.lock when an action fails on the lock", async () => {
    const menuPick = makeQuickPick();
    const shown: Array<{ message: string; actions: string[] }> = [];
    (stub as Record<string, unknown>).window = {
      ...baseWindow,
      createQuickPick: () => menuPick,
      showErrorMessage: async (message: string, ...actions: string[]) => {
        shown.push({ message, actions });
      },
      withProgress: async (_o: unknown, task: () => unknown) => task(),
    };
    const entry = {
      root: "/repo",
      service: {
        getCurrentBranch: async () => "main",
        headCommit: async () => "abc",
        getBranches: async () => [],
        fetch: async () => {
          throw new Error("fatal: Unable to create '.git/index.lock'");
        },
      },
    } as unknown as RepoEntry;
    const { controller } = makeController();
    controller.setRepos([entry]);
    await commands.get("git-brains.status.menu")?.();
    menuPick.accept("update");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(shown.length, 1);
    assert.match(shown[0].message, /index\.lock/);
    assert.deepEqual(shown[0].actions, ["Retry"]);
  });
});
