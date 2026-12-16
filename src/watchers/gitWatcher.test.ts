import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

interface FakeWatcher {
  pattern: unknown;
  create: Array<(uri: unknown) => void>;
  change: Array<(uri: unknown) => void>;
  del: Array<(uri: unknown) => void>;
  onDidCreate(fn: (uri: unknown) => void): void;
  onDidChange(fn: (uri: unknown) => void): void;
  onDidDelete(fn: (uri: unknown) => void): void;
  dispose(): void;
  disposed: boolean;
}

const watchers: FakeWatcher[] = [];
let saveListeners: Array<(doc: unknown) => void> = [];

function makeWatcher(pattern: unknown): FakeWatcher {
  const watcher: FakeWatcher = {
    pattern,
    create: [],
    change: [],
    del: [],
    disposed: false,
    onDidCreate(fn) {
      this.create.push(fn);
    },
    onDidChange(fn) {
      this.change.push(fn);
    },
    onDidDelete(fn) {
      this.del.push(fn);
    },
    dispose() {
      this.disposed = true;
    },
  };
  watchers.push(watcher);
  return watcher;
}

const stub = installVscodeStub({
  workspace: {
    createFileSystemWatcher: (pattern: unknown) => makeWatcher(pattern),
    onDidSaveTextDocument: (fn: (doc: unknown) => void) => {
      saveListeners.push(fn);
      return { dispose: () => {} };
    },
  },
});
void stub;

let GitWatcher: typeof import("./gitWatcher.ts").GitWatcher;
before(async () => {
  ({ GitWatcher } = await import("./gitWatcher.ts"));
});

function makeWatcherFor(suffix: string): FakeWatcher {
  const found = watchers.find((w) => {
    const pattern = w.pattern as { pattern?: string };
    return pattern.pattern === suffix;
  });
  assert.ok(found, `no watcher for ${suffix}`);
  return found;
}

describe("GitWatcher", () => {
  beforeEach(() => {
    watchers.length = 0;
    saveListeners = [];
  });

  function makeWatcher(roots = ["/repo"]) {
    const events: Array<{ scope: string }> = [];
    const invalidations: number[] = [];
    const router = {
      broadcastEvent: (name: string, data: { scope: string }) => {
        if (name === "gitStateChanged") events.push(data);
      },
    } as unknown as import("../messages/messageRouter.ts").MessageRouter;
    const watcher = new GitWatcher(roots, router, () => {
      invalidations.push(1);
    });
    const states: string[] = [];
    watcher.onDidChangeState((scope) => states.push(scope));
    return { watcher, events, invalidations, states };
  }

  it("watches every root's git files", () => {
    makeWatcher(["/a", "/b"]);
    for (const suffix of [
      "HEAD",
      "index",
      "MERGE_HEAD",
      "CHERRY_PICK_HEAD",
      "COMMIT_EDITMSG",
      "refs/heads/**",
      "refs/remotes/**",
      "refs/tags/**",
      "rebase-merge/**",
      "rebase-apply/**",
    ]) {
      const count = watchers.filter(
        (w) => (w.pattern as { pattern: string }).pattern === suffix,
      ).length;
      assert.equal(count, 2, `expected two watchers for ${suffix}`);
    }
    const workspaceWatchers = watchers.filter(
      (w) => (w.pattern as { pattern: string }).pattern === "**/*",
    );
    assert.equal(workspaceWatchers.length, 2);
  });

  it("debounces a burst of changes into one event per scope", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { events, states, invalidations } = makeWatcher();
    const head = makeWatcherFor("HEAD");
    head.change[0]?.(undefined);
    head.change[0]?.(undefined);
    t.mock.timers.tick(299);
    assert.equal(events.length, 0);
    t.mock.timers.tick(1);
    assert.deepEqual(events, [{ scope: "all" }]);
    assert.deepEqual(states, ["all"]);
    assert.equal(invalidations.length, 1);
  });

  it("broadcasts a separate scope for index changes", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { events } = makeWatcher();
    makeWatcherFor("index").change[0]?.(undefined);
    t.mock.timers.tick(300);
    assert.deepEqual(events, [{ scope: "status" }]);
  });

  it("notifies status on save", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { events } = makeWatcher();
    saveListeners[0]?.(undefined);
    t.mock.timers.tick(300);
    assert.deepEqual(events, [{ scope: "status" }]);
  });

  it("ignores files created inside .git for the workspace watcher", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { events } = makeWatcher();
    const workspaceWatcher = watchers.find(
      (w) => (w.pattern as { pattern: string }).pattern === "**/*",
    );
    assert.ok(workspaceWatcher);
    workspaceWatcher.create[0]?.({ fsPath: "/repo/.git/index" });
    t.mock.timers.tick(300);
    assert.equal(events.length, 0);

    workspaceWatcher.create[0]?.({ fsPath: "/repo/src/new.ts" });
    t.mock.timers.tick(300);
    assert.deepEqual(events, [{ scope: "status" }]);
  });

  it("clears pending timers and disposes watchers on dispose", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { watcher, events } = makeWatcher();
    makeWatcherFor("HEAD").change[0]?.(undefined);
    watcher.dispose();
    t.mock.timers.tick(1000);
    assert.equal(events.length, 0);
    assert.ok(watchers.every((w) => w.disposed));
  });
});
