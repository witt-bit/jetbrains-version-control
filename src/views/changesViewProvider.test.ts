import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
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

void stub;
void timers;
void resolveDelay;
void delayGate;
