import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

const scheduled: Array<{ fn: () => void; delay: number }> = [];
const cleared: unknown[] = [];
const pending = new Set<number>();
let nextId = 1;

installVscodeStub({
  workspace: {
    workspaceFolders: [{ uri: { fsPath: "/repo", path: "/repo" } }],
    getConfiguration: () => ({ get: () => undefined }),
  },
  env: { language: "en" },
  l10n: { t: (message: string) => message },
});

const originalSetTimeout = globalThis.setTimeout;
const originalClearTimeout = globalThis.clearTimeout;

function flushTimers() {
  while (scheduled.length > 0) {
    const next = scheduled.shift();
    next?.fn();
  }
}

let CommitViewProvider: typeof import("./commitViewProvider.ts").CommitViewProvider;
before(async () => {
  ({ CommitViewProvider } = await import("./commitViewProvider.ts"));
});

const extensionUri = {
  fsPath: "/ext",
  path: "/ext",
  toString: () => "file:///ext",
};

function makeRouter() {
  const listeners: Array<(event: string, data: unknown) => void> = [];
  const broadcasts: Array<{ event: string; data: unknown }> = [];
  const registered: unknown[] = [];
  return {
    listeners,
    broadcasts,
    registered,
    onBroadcast: (fn: (event: string, data: unknown) => void) => {
      listeners.push(fn);
      return { dispose: () => {} };
    },
    registerWebview: (webview: unknown) => {
      registered.push(webview);
      return { dispose: () => {} };
    },
    broadcastEvent: (event: string, data: unknown) => {
      broadcasts.push({ event, data });
    },
  };
}

function makeBadgeView() {
  return { badge: undefined as unknown };
}

function makeService(files: Array<{ path: string }> | Error) {
  return {
    getWorkingTreeChanges: async () => {
      if (files instanceof Error) throw files;
      return files;
    },
  };
}

function makeView(visible = true) {
  const visibility: Array<() => void> = [];
  const dispose: Array<() => void> = [];
  return {
    visible,
    webview: {
      options: undefined,
      html: "",
      asWebviewUri: (uri: unknown) => uri,
      cspSource: "vscode-webview:",
    },
    onDidChangeVisibility: (fn: () => void) => {
      visibility.push(fn);
      return { dispose: () => {} };
    },
    onDidDispose: (fn: () => void) => {
      dispose.push(fn);
      return { dispose: () => {} };
    },
    show() {
      this.visible = true;
      for (const fn of visibility) fn();
    },
    hide() {
      this.visible = false;
      for (const fn of visibility) fn();
    },
    disposeView() {
      for (const fn of dispose) fn();
    },
  };
}

describe("CommitViewProvider", () => {
  beforeEach(() => {
    scheduled.length = 0;
    cleared.length = 0;
    pending.clear();
    nextId = 1;
    globalThis.setTimeout = ((fn: () => void, delay = 0) => {
      const id = nextId++;
      scheduled.push({ fn, delay });
      pending.add(id);
      return id;
    }) as unknown as typeof setTimeout;
    globalThis.clearTimeout = ((id: unknown) => {
      cleared.push(id);
      pending.delete(id as number);
    }) as unknown as typeof clearTimeout;
  });

  it("sets the badge to the number of distinct pending paths", async () => {
    const router = makeRouter();
    const badgeView = makeBadgeView();
    new CommitViewProvider(
      extensionUri as never,
      router as never,
      [],
      [
        makeService([{ path: "a.ts" }, { path: "a.ts" }, { path: "b.ts" }]),
        makeService([{ path: "b.ts" }, { path: "c.ts" }]),
      ] as never,
      badgeView as never,
    );
    assert.equal(scheduled.length, 1);
    assert.equal(scheduled[0]?.delay, 300);
    flushTimers();
    await Promise.resolve();
    await Promise.resolve();
    // Per-repo distinct paths are summed, matching VS Code's SCM badge.
    assert.deepEqual(badgeView.badge, {
      value: 4,
      tooltip: "4 pending changes",
    });
  });

  it("clears the badge when there are no changes and skips failing repos", async () => {
    const router = makeRouter();
    const badgeView = makeBadgeView();
    badgeView.badge = { value: 9 };
    new CommitViewProvider(
      extensionUri as never,
      router as never,
      [],
      [makeService(new Error("not a repo")), makeService([])] as never,
      badgeView as never,
    );
    flushTimers();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(badgeView.badge, undefined);
  });

  it("debounces badge refreshes triggered by state broadcasts", () => {
    const router = makeRouter();
    const badgeView = makeBadgeView();
    new CommitViewProvider(
      extensionUri as never,
      router as never,
      [],
      [makeService([])] as never,
      badgeView as never,
    );
    assert.equal(scheduled.length, 1);
    for (const listener of router.listeners) {
      listener("commitStateChanged", {});
      listener("gitStateChanged", { scope: "all" });
      listener("unrelated", {});
    }
    // Two relevant broadcasts → two new timers, each clearing the last one.
    assert.equal(scheduled.length, 3);
    assert.equal(cleared.length, 2);
  });

  it("registers the webview and refreshes caches when the view becomes visible", () => {
    const router = makeRouter();
    const badgeView = makeBadgeView();
    const invalidations: string[] = [];
    const provider = new CommitViewProvider(
      extensionUri as never,
      router as never,
      [{ invalidate: () => invalidations.push("cache") }] as never,
      [makeService([])] as never,
      badgeView as never,
    );
    const view = makeView(true);
    provider.resolveWebviewView(view as never, {} as never, {} as never);
    assert.match(view.webview.html, /data-mode="commit"/);
    assert.equal(router.registered.length, 1);

    const beforeCount = scheduled.length;
    view.show();
    const visibilityTimer = scheduled.at(-1);
    assert.equal(scheduled.length, beforeCount + 1);
    assert.equal(visibilityTimer?.delay, 100);
    visibilityTimer?.fn();
    assert.deepEqual(invalidations, ["cache"]);
    assert.ok(
      router.broadcasts.some((entry) => entry.event === "commitStateChanged"),
    );
    assert.ok(
      router.broadcasts.some((entry) => entry.event === "gitStateChanged"),
    );
  });

  it("refreshes once after the first open", () => {
    const router = makeRouter();
    const invalidations: string[] = [];
    const provider = new CommitViewProvider(
      extensionUri as never,
      router as never,
      [{ invalidate: () => invalidations.push("cache") }] as never,
      [makeService([])] as never,
      makeBadgeView() as never,
    );
    const view = makeView(true);
    provider.resolveWebviewView(view as never, {} as never, {} as never);

    const first = scheduled.at(-1);
    assert.equal(first?.delay, 200);
    first?.fn();
    assert.deepEqual(invalidations, ["cache"]);
    assert.ok(
      router.broadcasts.some((entry) => entry.event === "commitStateChanged"),
    );
  });

  it("does nothing when the view is hidden", () => {
    const router = makeRouter();
    const provider = new CommitViewProvider(
      extensionUri as never,
      router as never,
      [],
      [makeService([])] as never,
      makeBadgeView() as never,
    );
    const view = makeView(true);
    provider.resolveWebviewView(view as never, {} as never, {} as never);
    const broadcastsBefore = router.broadcasts.length;
    view.hide();
    assert.equal(router.broadcasts.length, broadcastsBefore);
  });

  it("clears the pending badge timer on view dispose and on dispose()", () => {
    const router = makeRouter();
    const provider = new CommitViewProvider(
      extensionUri as never,
      router as never,
      [],
      [makeService([])] as never,
      makeBadgeView() as never,
    );
    const view = makeView(true);
    provider.resolveWebviewView(view as never, {} as never, {} as never);
    // The constructor's badge timer was superseded by the one scheduled inside
    // resolveWebviewView, leaving the badge timer and the 200 ms refresh timer.
    assert.equal(pending.size, 2);
    cleared.length = 0;
    view.disposeView();
    assert.equal(cleared.length, 1);
    assert.equal(pending.size, 1);
    provider.dispose();
    // Only the badge timer is tracked; the 200 ms refresh timer is not.
    assert.equal(cleared.length, 1);
    assert.equal(pending.size, 1);
  });
});

void originalSetTimeout;
void originalClearTimeout;
