import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

interface Recorded {
  editor: FakeEditor;
  decorations: unknown[];
}

const decorationCalls: Recorded[] = [];
const listeners: Record<string, Array<(arg: unknown) => void>> = {};
const config: Record<string, Record<string, unknown>> = {
  // biome-ignore lint/suspicious/noTemplateCurlyInString: config template tokens
  "jgc.caretBlame": { enabled: true, format: "${who}, ${date} * ${message}" },
  "jgc.blame": { dateFormat: "yyyy-MM-dd HH:mm" },
};

installVscodeStub({
  workspace: {
    workspaceFolders: [{ uri: { fsPath: "/repo", path: "/repo" } }],
    getConfiguration: (section: string) => ({
      get: (key: string, fallback?: unknown) =>
        config[section]?.[key] ?? fallback,
    }),
    onDidSaveTextDocument: (fn: (doc: unknown) => void) => {
      listeners.save = [...(listeners.save ?? []), fn];
      return { dispose: () => {} };
    },
    onDidCloseTextDocument: (fn: (doc: unknown) => void) => {
      listeners.close = [...(listeners.close ?? []), fn];
      return { dispose: () => {} };
    },
    onDidChangeConfiguration: (fn: (e: unknown) => void) => {
      listeners.config = [...(listeners.config ?? []), fn];
      return { dispose: () => {} };
    },
  },
  window: {
    createTextEditorDecorationType: (options: unknown) => ({
      options,
      dispose: () => {},
    }),
    onDidChangeTextEditorSelection: (fn: (e: unknown) => void) => {
      listeners.selection = [...(listeners.selection ?? []), fn];
      return { dispose: () => {} };
    },
    onDidChangeActiveTextEditor: (fn: (editor: unknown) => void) => {
      listeners.active = [...(listeners.active ?? []), fn];
      return { dispose: () => {} };
    },
    activeTextEditor: undefined,
  },
  env: { language: "en" },
  l10n: { t: (message: string) => message },
});

interface FakeEditor {
  document: {
    uri: { scheme: string; fsPath: string; toString: () => string };
    version: number;
    isDirty: boolean;
    lineAt: (line: number) => { range: { end: unknown } };
  };
  selection: { active: { line: number } };
  setDecorations: (type: unknown, decorations: unknown[]) => void;
}

function makeEditor(options: {
  line?: number;
  version?: number;
  dirty?: boolean;
  scheme?: string;
  fsPath?: string;
}): FakeEditor {
  const editor: FakeEditor = {
    document: {
      uri: {
        scheme: options.scheme ?? "file",
        fsPath: options.fsPath ?? "/repo/src/a.ts",
        toString: () => `file://${options.fsPath ?? "/repo/src/a.ts"}`,
      },
      version: options.version ?? 1,
      isDirty: options.dirty ?? false,
      lineAt: () => ({ range: { end: { line: options.line ?? 0 } } }),
    },
    selection: { active: { line: options.line ?? 0 } },
    setDecorations: (_type, decorations) => {
      decorationCalls.push({ editor, decorations });
    },
  };
  return editor;
}

function blameLine(overrides: Record<string, unknown> = {}) {
  return {
    hash: "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0",
    shortHash: "a1b2c3d4",
    authorName: "Alice",
    authorEmail: "alice@x.com",
    authorTime: 1761350000,
    authorDate: "2025/10/25",
    lineNumber: 1,
    summary: "fix: guard against null user",
    uncommitted: false,
    ...overrides,
  };
}

let CaretBlameController: typeof import("./caretBlame.ts").CaretBlameController;
before(async () => {
  ({ CaretBlameController } = await import("./caretBlame.ts"));
});

function makeRouter() {
  const broadcasts: Array<(event: string, data: unknown) => void> = [];
  return {
    onBroadcast: (fn: (event: string, data: unknown) => void) => {
      broadcasts.push(fn);
      return { dispose: () => {} };
    },
    broadcasts,
    emit(event: string, data: unknown) {
      for (const fn of broadcasts) fn(event, data);
    },
  };
}

function makeService(lines: unknown[], identity: unknown = null) {
  return {
    root: "/repo",
    service: {
      blame: async () => lines,
      getCurrentUser: async () => identity,
    },
  };
}

function render(controller: unknown, editor: FakeEditor): Promise<void> {
  return (controller as { render(e: unknown): Promise<void> }).render(editor);
}

async function settle() {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

describe("CaretBlameController", () => {
  beforeEach(() => {
    decorationCalls.length = 0;
    for (const key of Object.keys(listeners)) delete listeners[key];
    config["jgc.caretBlame"] = {
      enabled: true,
      // biome-ignore lint/suspicious/noTemplateCurlyInString: config template tokens
      format: "${who}, ${date} * ${message}",
    };
    config["jgc.blame"] = { dateFormat: "yyyy-MM-dd HH:mm" };
  });

  it("renders end-of-line blame for the caret line", async () => {
    const router = makeRouter();
    const controller = new CaretBlameController(
      [makeService([blameLine()]) as never],
      router as never,
    );
    const editor = makeEditor({ line: 0 });
    await render(controller, editor);
    const last = decorationCalls.at(-1);
    assert.equal(last?.decorations.length, 1);
    const decoration = last?.decorations[0] as {
      renderOptions: { after: { contentText: string } };
    };
    assert.match(decoration.renderOptions.after.contentText, /^Alice, /);
    assert.match(decoration.renderOptions.after.contentText, /\* fix: guard/);
    controller.dispose();
  });

  it("shows nothing for an uncommitted line", async () => {
    const router = makeRouter();
    const controller = new CaretBlameController(
      [makeService([blameLine({ uncommitted: true })]) as never],
      router as never,
    );
    const editor = makeEditor({ line: 0 });
    await render(controller, editor);
    assert.deepEqual(decorationCalls.at(-1)?.decorations, []);
    controller.dispose();
  });

  it("shows nothing when blame has no entry for the line", async () => {
    const router = makeRouter();
    const controller = new CaretBlameController(
      [makeService([blameLine({ lineNumber: 99 })]) as never],
      router as never,
    );
    const editor = makeEditor({ line: 0 });
    await render(controller, editor);
    assert.deepEqual(decorationCalls.at(-1)?.decorations, []);
    controller.dispose();
  });

  it("uses the You label for the repo's own committer identity", async () => {
    const router = makeRouter();
    const controller = new CaretBlameController(
      [
        makeService([blameLine()], {
          name: "Alice",
          email: "alice@x.com",
        }) as never,
      ],
      router as never,
    );
    const editor = makeEditor({ line: 0 });
    await render(controller, editor);
    const decoration = decorationCalls.at(-1)?.decorations[0] as {
      renderOptions: { after: { contentText: string } };
    };
    assert.match(decoration.renderOptions.after.contentText, /^You, /);
    controller.dispose();
  });

  it("skips non-file documents and disabled configuration", async () => {
    const router = makeRouter();
    const controller = new CaretBlameController(
      [makeService([blameLine()]) as never],
      router as never,
    );
    await render(controller, makeEditor({ scheme: "untitled" }));
    assert.equal(decorationCalls.length, 0);

    config["jgc.caretBlame"].enabled = false;
    for (const fn of listeners.config ?? []) {
      fn({ affectsConfiguration: (s: string) => s === "jgc.caretBlame" });
    }
    await render(controller, makeEditor({ line: 0 }));
    assert.equal(decorationCalls.length, 0);
    controller.dispose();
  });

  it("reuses the blame snapshot while the document is dirty", async () => {
    const router = makeRouter();
    let calls = 0;
    const service = {
      root: "/repo",
      service: {
        blame: async () => {
          calls += 1;
          return [blameLine()];
        },
        getCurrentUser: async () => null,
      },
    };
    const controller = new CaretBlameController(
      [service as never],
      router as never,
    );
    const editor = makeEditor({ line: 0, dirty: true, version: 1 });
    await render(controller, editor);
    editor.document.version = 2;
    await render(controller, editor);
    assert.equal(calls, 1);
    controller.dispose();
  });

  it("re-blames after save and clears on git state changes", async () => {
    const router = makeRouter();
    let calls = 0;
    const service = {
      root: "/repo",
      service: {
        blame: async () => {
          calls += 1;
          return [blameLine()];
        },
        getCurrentUser: async () => null,
      },
    };
    const controller = new CaretBlameController(
      [service as never],
      router as never,
    );
    const editor = makeEditor({ line: 0, version: 1 });
    (
      globalThis as unknown as {
        __vscodeStub: { window: { activeTextEditor?: unknown } };
      }
    ).__vscodeStub.window.activeTextEditor = editor;
    await render(controller, editor);
    assert.equal(calls, 1);

    editor.document.version = 2;
    for (const fn of listeners.save ?? []) fn(editor.document);
    await settle();
    assert.equal(calls, 2);

    router.emit("gitStateChanged", { scope: "all" });
    await settle();
    assert.equal(calls, 3);

    router.emit("commitStateChanged", {});
    await settle();
    assert.equal(calls, 3);
    controller.dispose();
  });

  it("drops a stale render when the caret moved on", async () => {
    const router = makeRouter();
    const releases: Array<(lines: unknown[]) => void> = [];
    const service = {
      root: "/repo",
      service: {
        blame: () =>
          new Promise<unknown[]>((resolve) => {
            releases.push(resolve);
          }),
        getCurrentUser: async () => null,
      },
    };
    const controller = new CaretBlameController(
      [service as never],
      router as never,
    );
    const editor = makeEditor({ line: 0 });
    const first = render(controller, editor);
    const second = render(controller, editor);
    await settle();
    // The first render is now stale; resolving it must not paint.
    releases[0]?.([blameLine()]);
    await first;
    assert.equal(decorationCalls.length, 0);
    releases[1]?.([blameLine()]);
    await second;
    assert.equal(decorationCalls.length, 1);
    controller.dispose();
  });

  it("debounces cursor movement into one render", async () => {
    const router = makeRouter();
    let calls = 0;
    const service = {
      root: "/repo",
      service: {
        blame: async () => {
          calls += 1;
          return [blameLine()];
        },
        getCurrentUser: async () => null,
      },
    };
    const controller = new CaretBlameController(
      [service as never],
      router as never,
    );
    const editor = makeEditor({ line: 0 });
    for (const fn of listeners.selection ?? []) {
      fn({ textEditor: editor });
      fn({ textEditor: editor });
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
    await settle();
    assert.equal(calls, 1);
    controller.dispose();
  });
});
