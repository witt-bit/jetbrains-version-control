import assert from "node:assert/strict";
import { afterEach, before, beforeEach, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

const executed: unknown[][] = [];
const broadcasts: Array<{ event: string; data: unknown }> = [];
let timers: Array<{ fn: () => void; delay: number }> = [];
let resolveDelay: ((value: unknown) => void) | undefined;
let delayGate: Promise<unknown> | undefined;

const stub = installVscodeStub({
  commands: {
    executeCommand: async (...args: unknown[]) => {
      executed.push(args);
      return undefined;
    },
  },
  workspace: {
    workspaceFolders: [{ uri: { fsPath: "/repo", path: "/repo" } }],
    getConfiguration: () => ({ get: () => undefined }),
  },
  env: { language: "en" },
  window: {
    tabGroups: {
      all: [],
      onDidChangeTabs: () => ({ dispose: () => {} }),
    },
  },
}) as {
  commands: { executeCommand: (...args: unknown[]) => Promise<unknown> };
};

const router = {
  registerWebview: () => ({ dispose: () => {} }),
  broadcastEvent: (event: string, data: unknown) => {
    broadcasts.push({ event, data });
  },
} as unknown as import("../messages/messageRouter.ts").MessageRouter;

const extensionUri = {
  fsPath: "/ext",
  path: "/ext",
  toString: () => "file:///ext",
};

let ChangesViewProvider: typeof import("./changesViewProvider.ts").ChangesViewProvider;
let CHANGES_VIEW_VISIBLE_KEY: typeof import("./changesViewProvider.ts").CHANGES_VIEW_VISIBLE_KEY;
before(async () => {
  ({ ChangesViewProvider, CHANGES_VIEW_VISIBLE_KEY } = await import(
    "./changesViewProvider.ts"
  ));
});

describe("ChangesViewProvider", () => {
  beforeEach(() => {
    executed.length = 0;
    broadcasts.length = 0;
    timers = [];
  });

  it("exposes the context key used by the when clause", () => {
    assert.equal(CHANGES_VIEW_VISIBLE_KEY, "jgc.changesViewVisible");
    assert.equal(ChangesViewProvider.viewType, "git-brains.changes");
  });

  it("starts with no base ref and remembers one on reveal", async () => {
    const provider = new ChangesViewProvider(extensionUri as never, router);
    assert.equal(provider.getBaseRef(), null);
    const original = globalThis.setTimeout;
    globalThis.setTimeout = ((fn: () => void) => {
      fn();
      return 0;
    }) as unknown as typeof setTimeout;
    try {
      await provider.reveal("main");
    } finally {
      globalThis.setTimeout = original;
    }
    assert.equal(provider.getBaseRef(), "main");
  });

  it("sets the context key, opens the container and focuses the view on reveal", async () => {
    const provider = new ChangesViewProvider(extensionUri as never, router);
    const original = globalThis.setTimeout;
    globalThis.setTimeout = ((fn: () => void) => {
      fn();
      return 0;
    }) as unknown as typeof setTimeout;
    try {
      await provider.reveal("main");
    } finally {
      globalThis.setTimeout = original;
    }
    const ids = executed.map((call) => call[0]);
    assert.deepEqual(ids, [
      "setContext",
      "workbench.view.extension.git-brains-changes",
      "git-brains.changes.focus",
    ]);
    assert.equal(executed[0]?.[2], true);
    assert.equal(broadcasts.at(-1)?.event, "commitStateChanged");
  });

  it("still focuses the view when the container command fails", async () => {
    stub.commands.executeCommand = async (...args: unknown[]) => {
      executed.push(args);
      if (args[0] === "workbench.view.extension.git-brains-changes") {
        throw new Error("container unavailable");
      }
      return undefined;
    };
    const provider = new ChangesViewProvider(extensionUri as never, router);
    const original = globalThis.setTimeout;
    globalThis.setTimeout = ((fn: () => void) => {
      fn();
      return 0;
    }) as unknown as typeof setTimeout;
    try {
      await provider.reveal();
    } finally {
      globalThis.setTimeout = original;
    }
    assert.ok(executed.some((call) => call[0] === "git-brains.changes.focus"));
  });

  it("hides by flipping the context key back to false", async () => {
    stub.commands.executeCommand = async (...args: unknown[]) => {
      executed.push(args);
      return undefined;
    };
    await ChangesViewProvider.hide();
    assert.deepEqual(executed[0], [
      "setContext",
      "jgc.changesViewVisible",
      false,
    ]);
  });

  it("tracks the diff tab it opened", () => {
    const provider = new ChangesViewProvider(extensionUri as never, router);
    provider.noteDiffTabOpened("a.ts vs main");
    assert.equal(provider.getBaseRef(), null);
  });

  it("resolves a webview view with the changes mode and nudges a refresh", () => {
    const provider = new ChangesViewProvider(extensionUri as never, router);
    const webview = {
      options: undefined,
      html: "",
      asWebviewUri: (uri: unknown) => uri,
      cspSource: "vscode-webview:",
    };
    const view = {
      visible: true,
      webview,
      onDidChangeVisibility: () => ({ dispose: () => {} }),
      onDidDispose: () => ({ dispose: () => {} }),
    };
    const original = globalThis.setTimeout;
    const scheduled: Array<() => void> = [];
    globalThis.setTimeout = ((fn: () => void) => {
      scheduled.push(fn);
      return 0;
    }) as unknown as typeof setTimeout;
    try {
      provider.resolveWebviewView(view as never, {} as never, {} as never);
    } finally {
      globalThis.setTimeout = original;
    }
    assert.match(webview.html, /data-mode="changes"/);
    assert.equal(scheduled.length, 1);
    scheduled[0]?.();
    assert.equal(broadcasts.at(-1)?.event, "commitStateChanged");
  });
});

interface FakeView {
  visible: boolean;
  webview: Record<string, unknown>;
  onDidChangeVisibility: (cb: () => void) => { dispose(): void };
  onDidDispose: (cb: () => void) => { dispose(): void };
}

/** Timers the provider schedules; a test runs them by hand. */
let scheduled: Array<() => void> = [];
let realSetTimeout: typeof globalThis.setTimeout;
let realClearTimeout: typeof globalThis.clearTimeout;

const installFakeTimers = () => {
  scheduled = [];
  realSetTimeout = globalThis.setTimeout;
  realClearTimeout = globalThis.clearTimeout;
  const handles = new Map<number, () => void>();
  let next = 0;
  globalThis.setTimeout = ((fn: () => void) => {
    const id = next++;
    handles.set(id, fn);
    scheduled.push(() => handles.get(id)?.());
    return id as unknown as ReturnType<typeof setTimeout>;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((id: number) => {
    const fn = handles.get(id);
    if (fn) scheduled = scheduled.filter((entry) => entry !== fn);
    handles.delete(id);
  }) as unknown as typeof clearTimeout;
};

const restoreTimers = () => {
  globalThis.setTimeout = realSetTimeout;
  globalThis.clearTimeout = realClearTimeout;
};

const flushTimers = () => {
  // A restore may schedule another timer; run the queue to a fixed point.
  for (let guard = 0; guard < 5 && scheduled.length > 0; guard++) {
    const pending = scheduled.splice(0, scheduled.length);
    for (const fn of pending) fn();
  }
};

/**
 * A view whose visibility and disposal the test drives, plus a tab-model stub
 * that hands back the listener registered by `resolveWebviewView`.
 */
function harness(options: { visible?: boolean; tabs?: string[] } = {}) {
  const visibility: Array<() => void> = [];
  const disposeCbs: Array<() => void> = [];
  const tabListeners: Array<(e: { closed: Array<{ label: string }> }) => void> =
    [];
  let disposedListeners = 0;
  let disposedRouters = 0;

  const view: FakeView = {
    visible: options.visible ?? true,
    webview: {
      options: undefined,
      html: "",
      asWebviewUri: (uri: unknown) => uri,
      cspSource: "vscode-webview:",
    },
    onDidChangeVisibility: (cb: () => void) => {
      visibility.push(cb);
      return { dispose: () => {} };
    },
    onDidDispose: (cb: () => void) => {
      disposeCbs.push(cb);
      return { dispose: () => {} };
    },
  };

  const tabGroups = {
    all: (options.tabs ?? []).map((label) => ({ tabs: [{ label }] })),
    onDidChangeTabs: (
      cb: (e: { closed: Array<{ label: string }> }) => void,
    ) => {
      tabListeners.push(cb);
      return {
        dispose: () => {
          disposedListeners++;
        },
      };
    },
  };

  const localRouter = {
    registerWebview: () => ({
      dispose: () => {
        disposedRouters++;
      },
    }),
    broadcastEvent: (event: string, data: unknown) => {
      broadcasts.push({ event, data });
    },
  } as unknown as import("../messages/messageRouter.ts").MessageRouter;

  const stubWindow = (stub as Record<string, unknown>).window as Record<
    string,
    unknown
  >;
  (stub as Record<string, unknown>).window = { ...stubWindow, tabGroups };

  const provider = new ChangesViewProvider(extensionUri as never, localRouter);
  provider.resolveWebviewView(view as never, {} as never, {} as never);

  return {
    provider,
    view,
    visibility,
    disposeCbs,
    tabListeners,
    setTabs(labels: string[]) {
      tabGroups.all = labels.map((label) => ({ tabs: [{ label }] }));
    },
    counts: () => ({ disposedListeners, disposedRouters }),
  };
}

const focusCount = () =>
  executed.filter((call) => call[0] === "git-brains.changes.focus").length;

describe("ChangesViewProvider sidebar restore", () => {
  beforeEach(() => {
    executed.length = 0;
    broadcasts.length = 0;
    installFakeTimers();
  });

  afterEach(() => {
    restoreTimers();
  });

  it("re-selects the container when its own diff tab closes", () => {
    const h = harness({ visible: false });
    h.provider.noteDiffTabOpened("a.ts vs main");

    h.tabListeners[0]?.({ closed: [{ label: "a.ts vs main" }] });

    assert.equal(focusCount(), 1);
    assert.deepEqual(
      executed.find((call) => call[0] === "git-brains.changes.focus")?.[1],
      { preserveFocus: true },
    );
    // The retry for a lagging tab model runs on the next turn.
    flushTimers();
    assert.equal(focusCount(), 2);
  });

  it("ignores a tab that is not the diff it opened", () => {
    const h = harness({ visible: false });
    h.provider.noteDiffTabOpened("a.ts vs main");
    h.tabListeners[0]?.({ closed: [{ label: "README.md" }] });
    flushTimers();
    assert.equal(focusCount(), 0);
  });

  it("stays put when no diff tab was opened", () => {
    const h = harness({ visible: false });
    h.tabListeners[0]?.({ closed: [{ label: "a.ts vs main" }] });
    flushTimers();
    assert.equal(focusCount(), 0);
  });

  it("leaves the sidebar alone while other editors are still open", () => {
    const h = harness({ visible: false, tabs: ["other.ts"] });
    h.provider.noteDiffTabOpened("a.ts vs main");
    h.tabListeners[0]?.({ closed: [{ label: "a.ts vs main" }] });
    assert.equal(focusCount(), 0);

    // The retry still checks: by then the editor area is empty.
    h.setTabs([]);
    flushTimers();
    assert.equal(focusCount(), 1);
  });

  it("does not re-focus a view that is already visible", () => {
    const h = harness({ visible: true });
    h.provider.noteDiffTabOpened("a.ts vs main");
    h.tabListeners[0]?.({ closed: [{ label: "a.ts vs main" }] });
    flushTimers();
    assert.equal(focusCount(), 0);
  });

  it("restores from the visibility fallback when the tab event is late", () => {
    const h = harness({ visible: false });
    h.provider.noteDiffTabOpened("a.ts vs main");
    h.visibility[0]?.();
    flushTimers();
    assert.equal(focusCount(), 1);
  });

  it("skips the fallback restore when the tab was already handled", () => {
    const h = harness({ visible: false });
    h.provider.noteDiffTabOpened("a.ts vs main");
    h.tabListeners[0]?.({ closed: [{ label: "a.ts vs main" }] });
    flushTimers();
    executed.length = 0;
    h.visibility[0]?.();
    flushTimers();
    assert.equal(focusCount(), 0);
  });

  it("cancels a pending restore when the view becomes visible again", () => {
    const h = harness({ visible: false });
    h.provider.noteDiffTabOpened("a.ts vs main");
    h.visibility[0]?.();
    h.view.visible = true;
    h.visibility[0]?.();
    flushTimers();
    assert.equal(focusCount(), 0);
    assert.equal(broadcasts.at(-1)?.event, "commitStateChanged");
  });

  it("disposes the tab listener and the webview router", () => {
    const h = harness();
    h.disposeCbs[0]?.();
    assert.deepEqual(h.counts(), { disposedListeners: 1, disposedRouters: 1 });
    // A pending restore must not fire after disposal.
    flushTimers();
    assert.equal(focusCount(), 0);
  });
});

void stub;
void timers;
void resolveDelay;
void delayGate;
