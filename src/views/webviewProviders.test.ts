import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

interface Panel {
  viewType: string;
  title: string;
  options: Record<string, unknown>;
  webview: {
    options: unknown;
    html: string;
    postMessage: (message: unknown) => void;
    asWebviewUri: (uri: unknown) => unknown;
    cspSource: string;
  };
  posted: unknown[];
  revealed: number;
  disposed: boolean;
  onDispose: Array<() => void>;
  onDidDispose(fn: () => void): { dispose: () => void };
  reveal(): void;
  dispose(): void;
}

const panels: Panel[] = [];

function makePanel(
  viewType: string,
  title: string,
  _column: unknown,
  options: Record<string, unknown>,
): Panel {
  const panel: Panel = {
    viewType,
    title,
    options,
    posted: [],
    revealed: 0,
    disposed: false,
    onDispose: [],
    webview: {
      options: undefined,
      html: "",
      postMessage: (message: unknown) => panel.posted.push(message),
      asWebviewUri: (uri: unknown) => uri,
      cspSource: "vscode-webview:",
    },
    onDidDispose(fn: () => void) {
      panel.onDispose.push(fn);
      return { dispose: () => {} };
    },
    reveal() {
      panel.revealed += 1;
    },
    dispose() {
      panel.disposed = true;
      for (const listener of panel.onDispose) listener();
    },
  };
  panels.push(panel);
  return panel;
}

const stub = installVscodeStub({
  window: {
    createWebviewPanel: makePanel,
    showErrorMessage: async () => undefined,
  },
  workspace: {
    workspaceFolders: [{ uri: { fsPath: "/repo", path: "/repo" } }],
    getConfiguration: () => ({ get: () => undefined }),
  },
  env: { language: "en" },
}) as { window: Record<string, unknown>; workspace: Record<string, unknown> };

const extensionUri = {
  fsPath: "/ext",
  path: "/ext",
  toString: () => "file:///ext",
};

function router() {
  const registered: unknown[] = [];
  const broadcasts: Array<{ event: string; data: unknown }> = [];
  return {
    registered,
    broadcasts,
    registerWebview: (webview: unknown) => {
      registered.push(webview);
      return { dispose: () => {} };
    },
    broadcastEvent: (event: string, data: unknown) => {
      broadcasts.push({ event, data });
    },
  } as unknown as import("../messages/messageRouter.ts").MessageRouter & {
    registered: unknown[];
    broadcasts: Array<{ event: string; data: unknown }>;
  };
}

let PushPanel: typeof import("./pushPanel.ts").PushPanel;
let RollbackPanel: typeof import("./rollbackPanel.ts").RollbackPanel;
let ConflictsManager: typeof import("./conflictsManager.ts").ConflictsManager;
let MergeEditorManager: typeof import("./mergeEditorManager.ts").MergeEditorManager;
let GitLogViewProvider: typeof import("./gitLogViewProvider.ts").GitLogViewProvider;
let WorktreeViewProvider: typeof import("./worktreeViewProvider.ts").WorktreeViewProvider;
before(async () => {
  ({ PushPanel } = await import("./pushPanel.ts"));
  ({ RollbackPanel } = await import("./rollbackPanel.ts"));
  ({ ConflictsManager } = await import("./conflictsManager.ts"));
  ({ MergeEditorManager } = await import("./mergeEditorManager.ts"));
  ({ GitLogViewProvider } = await import("./gitLogViewProvider.ts"));
  ({ WorktreeViewProvider } = await import("./worktreeViewProvider.ts"));
});

describe("PushPanel", () => {
  beforeEach(() => {
    panels.length = 0;
  });

  it("opens a push webview panel and registers the router", () => {
    const messages = router();
    const panel = new PushPanel(extensionUri as never, messages);
    panel.open("main", "upstream");
    assert.equal(panels.length, 1);
    const created = panels[0];
    assert.equal(created?.viewType, "git-brains.pushPanel");
    assert.match(created?.webview.html ?? "", /data-mode="push"/);
    assert.match(created?.webview.html ?? "", /data-branch="main"/);
    assert.match(created?.webview.html ?? "", /data-remote="upstream"/);
    assert.equal(messages.registered.length, 1);
  });

  it("reveals and re-sends init data when already open", () => {
    const panel = new PushPanel(extensionUri as never, router());
    panel.open("main");
    panel.open("dev", "fork");
    assert.equal(panels.length, 1);
    assert.equal(panels[0]?.revealed, 1);
    assert.deepEqual(panels[0]?.posted.at(-1), {
      type: "event",
      event: "pushPanelInit",
      data: { branchName: "dev", remoteName: "fork" },
    });
  });

  it("clears its reference on dispose so the next open creates a panel", () => {
    const panel = new PushPanel(extensionUri as never, router());
    panel.open("main");
    panel.close();
    assert.equal(panels[0]?.disposed, true);
    panel.open("main");
    assert.equal(panels.length, 2);
  });
});

describe("RollbackPanel", () => {
  beforeEach(() => {
    panels.length = 0;
  });

  it("opens with the serialised file list", () => {
    const messages = router();
    const panel = new RollbackPanel(extensionUri as never, messages);
    panel.open([{ path: "src/a.ts", status: "M", staged: false }]);
    const created = panels[0];
    assert.equal(created?.viewType, "git-brains.rollbackPanel");
    assert.match(created?.webview.html ?? "", /data-mode="rollback"/);
    assert.match(created?.webview.html ?? "", /data-files="/);
  });

  it("re-sends the file list on a second open", () => {
    const panel = new RollbackPanel(extensionUri as never, router());
    panel.open([]);
    panel.open([{ path: "b.ts", status: "D", staged: true }]);
    assert.equal(panels[0]?.revealed, 1);
    assert.deepEqual(panels[0]?.posted.at(-1), {
      type: "event",
      event: "rollbackPanelInit",
      data: { files: [{ path: "b.ts", status: "D", staged: true }] },
    });
  });
});

describe("RollbackPanel lifecycle", () => {
  beforeEach(() => {
    panels.length = 0;
  });

  it("closes the panel it owns and forgets it once disposed", () => {
    const panel = new RollbackPanel(extensionUri as never, router());
    panel.open([{ path: "a.ts", status: "M", staged: false }]);
    panel.close();
    assert.equal(panels[0]?.disposed, true);
    // onDidDispose cleared the reference, so a second close is a no-op.
    panel.close();
    assert.equal(panels.length, 1);
    panel.open([{ path: "b.ts", status: "M", staged: false }]);
    assert.equal(panels.length, 2);
  });
});

describe("ConflictsManager", () => {
  beforeEach(() => {
    panels.length = 0;
  });

  it("reveals the existing conflicts panel instead of opening a second one", () => {
    const manager = new ConflictsManager(extensionUri as never, router());
    manager.openConflictsPanel();
    manager.openConflictsPanel();
    assert.equal(panels.length, 1);
    assert.equal(panels[0]?.revealed, 1);
    assert.equal(panels[0]?.options.retainContextWhenHidden, true);
  });

  it("reopens after the panel was disposed", () => {
    const manager = new ConflictsManager(extensionUri as never, router());
    manager.openConflictsPanel();
    panels[0]?.dispose();
    manager.openConflictsPanel();
    assert.equal(panels.length, 2);
  });
});

describe("MergeEditorManager", () => {
  beforeEach(() => {
    panels.length = 0;
  });

  it("opens one panel per file and reveals the existing one", () => {
    const manager = new MergeEditorManager(extensionUri as never, router());
    manager.openMergeEditor("src/a.ts", "conflict");
    manager.openMergeEditor("src/a.ts");
    manager.openMergeEditor("src/b.ts");
    assert.equal(panels.length, 2);
    assert.equal(panels[0]?.revealed, 1);
    assert.match(panels[0]?.title ?? "", /a\.ts/);
    assert.match(panels[0]?.webview.html ?? "", /data-file="src\/a\.ts"/);
  });

  it("closes the panel for a file and forgets it", () => {
    const manager = new MergeEditorManager(extensionUri as never, router());
    manager.openMergeEditor("src/a.ts");
    manager.closeMergeEditor("src/a.ts");
    assert.equal(panels[0]?.disposed, true);
    manager.openMergeEditor("src/a.ts");
    assert.equal(panels.length, 2);
  });
});

describe("GitLogViewProvider / WorktreeViewProvider", () => {
  function webviewView(visible: boolean) {
    const visibilityListeners: Array<() => void> = [];
    const disposeListeners: Array<() => void> = [];
    return {
      visible,
      webview: {
        options: undefined,
        html: "",
        asWebviewUri: (uri: unknown) => uri,
        cspSource: "vscode-webview:",
      },
      onDidChangeVisibility: (fn: () => void) => {
        visibilityListeners.push(fn);
        return { dispose: () => {} };
      },
      onDidDispose: (fn: () => void) => {
        disposeListeners.push(fn);
        return { dispose: () => {} };
      },
      fireVisibility(next: boolean) {
        this.visible = next;
        for (const fn of visibilityListeners) fn();
      },
      fireDispose() {
        for (const fn of disposeListeners) fn();
      },
    };
  }

  it("tracks Git Log visibility and resets it on dispose", () => {
    const provider = new GitLogViewProvider(extensionUri as never, router());
    assert.equal(provider.isVisible, false);
    const view = webviewView(false);
    provider.resolveWebviewView(view as never, {} as never, {} as never);
    assert.equal(provider.isVisible, false);
    assert.match(view.webview.html, /data-mode="panel"/);
    view.fireVisibility(true);
    assert.equal(provider.isVisible, true);
    view.fireDispose();
    assert.equal(provider.isVisible, false);
  });

  it("tracks Worktree visibility and resets it on dispose", () => {
    const provider = new WorktreeViewProvider(extensionUri as never, router());
    const view = webviewView(true);
    provider.resolveWebviewView(view as never, {} as never, {} as never);
    assert.equal(provider.isVisible, true);
    assert.match(view.webview.html, /data-mode="worktree"/);
    view.fireVisibility(false);
    assert.equal(provider.isVisible, false);
    view.fireDispose();
    assert.equal(provider.isVisible, false);
  });
});

void stub;
void extensionUri;
