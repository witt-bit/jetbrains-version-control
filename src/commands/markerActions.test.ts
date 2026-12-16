import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

type Handler = (arg?: unknown, uri?: unknown) => Promise<void> | void;

const registered = new Map<string, Handler>();
const commands: unknown[][] = [];
const messages: string[] = [];
const clipboard: string[] = [];
const applied: unknown[] = [];
let applyResult = true;

installVscodeStub({
  commands: {
    registerCommand: (id: string, handler: Handler) => {
      registered.set(id, handler);
      return { dispose: () => {} };
    },
    executeCommand: async (...args: unknown[]) => {
      commands.push(args);
      return undefined;
    },
  },
  window: {
    activeTextEditor: undefined,
    visibleTextEditors: [],
    activeColorTheme: { kind: 2 },
    showInformationMessage: async (message: string) => {
      messages.push(message);
      return undefined;
    },
    showWarningMessage: async (message: string) => {
      messages.push(message);
      return undefined;
    },
    showErrorMessage: async (message: string) => {
      messages.push(message);
      return undefined;
    },
  },
  workspace: {
    applyEdit: async (edit: unknown) => {
      applied.push(edit);
      return applyResult;
    },
  },
  env: {
    clipboard: { writeText: async (text: string) => clipboard.push(text) },
  },
  l10n: { t: (message: string) => message },
});

const uri = {
  scheme: "file",
  fsPath: "/repo/src/a.ts",
  toString: () => "file:///repo/src/a.ts",
};

function makeEditor(
  options: {
    lines?: string[];
    dirty?: boolean;
    saveOk?: boolean;
    line?: number;
  } = {},
) {
  const lines = options.lines ?? ["a", "b", "c"];
  const editor = {
    document: {
      uri,
      languageId: "typescript",
      isDirty: options.dirty ?? false,
      lineCount: lines.length,
      lineAt: (line: number) => ({
        text: lines[line] ?? "",
        range: { end: { line, character: (lines[line] ?? "").length } },
        rangeIncludingLineBreak: { end: { line, character: 1 } },
      }),
      save: async () => {
        saved.push("save");
        return options.saveOk ?? true;
      },
    },
    selection: { active: { line: options.line ?? 0 } },
    revealRange: () => {},
  };
  return editor;
}

const saved: string[] = [];

/** One changed block on line 2 (0-based line 1) and one on line 3. */
const blocks = [
  { baseStart: 1, baseCount: 1, curStart: 1, curCount: 1 },
  { baseStart: 2, baseCount: 1, curStart: 2, curCount: 1 },
];

function makeMarkers(overrides: Record<string, unknown> = {}) {
  const peeks: unknown[] = [];
  const markers = {
    peeks,
    peek: (async (): Promise<unknown> => {
      peeks.push("peek");
      return {
        repo: {
          root: "/repo",
          service: {
            commitBlockChange: async (
              path: string,
              content: string,
              message: string,
            ) => {
              commits.push({ path, content, message });
              return "abcdef1234567890";
            },
          },
        },
        uri,
        base: ["a", "B", "c"],
        now: ["a", "b", "c"],
        blocks,
        trailingNewline: true,
        ...overrides,
      };
    }) as unknown as () => Promise<unknown>,
  };
  return markers;
}

const commits: Array<{ path: string; content: string; message: string }> = [];
const popupCalls: string[] = [];

let registerMarkerActions: typeof import("./markerActions.ts").registerMarkerActions;
let MARKER_COMMANDS: typeof import("./markerActions.ts").MARKER_COMMANDS;
before(async () => {
  ({ registerMarkerActions, MARKER_COMMANDS } = await import(
    "./markerActions.ts"
  ));
});

function setup(overrides: Record<string, unknown> = {}) {
  registered.clear();
  const markers = makeMarkers(overrides);
  const disposed = registerMarkerActions({
    markers: () => markers as never,
    log: () => {},
    onMutated: () => popupCalls.push("mutated"),
    popup: () =>
      ({
        show: () => popupCalls.push("show"),
        close: () => popupCalls.push("close"),
      }) as never,
  });
  assert.equal(disposed.length, 8);
  return markers;
}

function setActive(editor: unknown) {
  (
    globalThis as unknown as {
      __vscodeStub: { window: { activeTextEditor?: unknown } };
    }
  ).__vscodeStub.window.activeTextEditor = editor;
}

function stub() {
  return (
    globalThis as unknown as {
      __vscodeStub: {
        window: {
          activeTextEditor?: unknown;
          visibleTextEditors: unknown[];
        };
      };
    }
  ).__vscodeStub;
}

describe("registerMarkerActions", () => {
  beforeEach(() => {
    commands.length = 0;
    messages.length = 0;
    clipboard.length = 0;
    applied.length = 0;
    saved.length = 0;
    commits.length = 0;
    popupCalls.length = 0;
    applyResult = true;
    stub().window.visibleTextEditors = [];
    setActive(undefined);
  });

  it("registers every contributed command id", () => {
    setup();
    assert.deepEqual(
      [...registered.keys()].sort(),
      [
        MARKER_COMMANDS.close,
        MARKER_COMMANDS.commit,
        MARKER_COMMANDS.copy,
        MARKER_COMMANDS.manage,
        MARKER_COMMANDS.next,
        MARKER_COMMANDS.prev,
        MARKER_COMMANDS.rollback,
        MARKER_COMMANDS.showDiff,
      ].sort(),
    );
  });

  it("explains when the file is not in a repository", async () => {
    const markers = makeMarkers();
    markers.peek = async () => null;
    registered.clear();
    registerMarkerActions({ markers: () => markers as never });
    setActive(makeEditor());
    await registered.get(MARKER_COMMANDS.copy)?.(0);
    assert.match(messages.at(-1) ?? "", /not in a Git repository/);
  });

  it("explains when the caret is not on a change block", async () => {
    setup();
    setActive(makeEditor({ line: 0 }));
    await registered.get(MARKER_COMMANDS.copy)?.(0);
    assert.match(messages.at(-1) ?? "", /No change block at the cursor/);
  });

  it("ignores a card click aimed at another document", async () => {
    setup();
    const editor = makeEditor();
    setActive(editor);
    await registered.get(MARKER_COMMANDS.copy)?.(0, "file:///repo/other.ts");
    assert.equal(clipboard.length, 0);
  });

  it("copies the current lines of a block, or the base lines of a deletion", async () => {
    setup({ now: ["a", "b", "c"], blocks });
    setActive(makeEditor());
    await registered.get(MARKER_COMMANDS.copy)?.(1);
    assert.deepEqual(clipboard, ["b"]);

    clipboard.length = 0;
    setup({
      base: ["a", "B", "c"],
      now: ["a", "c"],
      blocks: [{ baseStart: 1, baseCount: 1, curStart: 1, curCount: 0 }],
    });
    setActive(makeEditor({ lines: ["a", "c"] }));
    await registered.get(MARKER_COMMANDS.copy)?.(1);
    assert.deepEqual(clipboard, ["B"]);
  });

  it("rolls back the block and saves a previously clean document", async () => {
    setup();
    setActive(makeEditor({ dirty: false }));
    await registered.get(MARKER_COMMANDS.rollback)?.(1);
    const edit = applied[0] as {
      edits: Array<{ range: unknown; newText: string }>;
    };
    assert.equal(edit.edits[0]?.newText, "B");
    assert.deepEqual(saved, ["save"]);
    assert.ok(popupCalls.includes("close"));
  });

  it("does not save a document that already had unsaved edits", async () => {
    setup();
    setActive(makeEditor({ dirty: true }));
    await registered.get(MARKER_COMMANDS.rollback)?.(1);
    assert.equal(applied.length, 1);
    assert.deepEqual(saved, []);
  });

  it("reports a failed rollback edit", async () => {
    applyResult = false;
    setup();
    setActive(makeEditor());
    await registered.get(MARKER_COMMANDS.rollback)?.(1);
    assert.match(messages.at(-1) ?? "", /Rollback failed/);
    assert.deepEqual(saved, []);
  });

  it("skips the rollback when there is no base content to restore", async () => {
    setup({
      base: undefined,
      blocks: [{ baseStart: 0, baseCount: 0, curStart: 0, curCount: 0 }],
    });
    setActive(makeEditor());
    await registered.get(MARKER_COMMANDS.rollback)?.(0);
    assert.equal(applied.length, 0);
  });

  it("jumps to the next and previous block and keeps the caret on its first line", async () => {
    setup();
    const editor = makeEditor({ line: 1 });
    setActive(editor);
    await registered.get(MARKER_COMMANDS.next)?.(1);
    assert.equal(editor.selection.active.line, 2);
    assert.ok(popupCalls.includes("show"));

    await registered.get(MARKER_COMMANDS.prev)?.(2);
    assert.equal(editor.selection.active.line, 1);
  });

  it("opens a diff for the block and selects it once the editor appears", async () => {
    setup();
    const editor = makeEditor({ line: 1 });
    setActive(editor);
    const diffEditor = makeEditor({ lines: ["a", "B", "c"] });
    let selection: { anchor: unknown; active: unknown } | undefined;
    (diffEditor as { selection?: unknown }).selection = undefined;
    Object.defineProperty(diffEditor, "selection", {
      get: () => selection,
      set: (value: { anchor: unknown; active: unknown }) => {
        selection = value;
      },
    });
    const originalSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = ((fn: () => void) => {
      stub().window.visibleTextEditors = [diffEditor];
      fn();
      return 0;
    }) as unknown as typeof setTimeout;
    try {
      await registered.get(MARKER_COMMANDS.showDiff)?.(1);
    } finally {
      globalThis.setTimeout = originalSetTimeout;
    }
    assert.equal(commands.at(-1)?.[0], "vscode.diff");
    assert.match(
      String(commands.at(-1)?.[1]),
      /git-brains:\/src\/a\.ts\?ref=HEAD/,
    );
    assert.ok(selection);
  });

  it("commits the selected block with the typed message", async () => {
    setup();
    const editor = makeEditor();
    setActive(editor);
    stub().window.visibleTextEditors = [editor];
    await registered.get(MARKER_COMMANDS.commit)?.({
      text: "  guard null  ",
      thread: { uri, range: { start: { line: 1 } } },
    });
    assert.deepEqual(commits, [
      { path: "src/a.ts", content: "a\nb\nc\n", message: "guard null" },
    ]);
    assert.ok(popupCalls.includes("mutated"));
    assert.match(messages.at(-1) ?? "", /Committed this change: abcdef1/);
  });

  it("requires a commit message and ignores non-reply invocations", async () => {
    setup();
    setActive(makeEditor());
    await registered.get(MARKER_COMMANDS.commit)?.();
    assert.equal(commits.length, 0);
    await registered.get(MARKER_COMMANDS.commit)?.({
      text: "   ",
      thread: { uri, range: { start: { line: 1 } } },
    });
    assert.equal(commits.length, 0);
    assert.match(messages.at(-1) ?? "", /Type a commit message/);
  });

  it("saves a dirty document before committing a block", async () => {
    setup();
    const editor = makeEditor({ dirty: true });
    setActive(editor);
    stub().window.visibleTextEditors = [editor];
    await registered.get(MARKER_COMMANDS.commit)?.({
      text: "msg",
      thread: { uri, range: { start: { line: 1 } } },
    });
    assert.deepEqual(saved, ["save"]);
    assert.equal(commits.length, 1);
  });

  it("surfaces a failed block commit", async () => {
    setup({
      repo: {
        root: "/repo",
        service: {
          commitBlockChange: async () => {
            throw new Error("nothing to commit");
          },
        },
      },
    });
    const editor = makeEditor();
    setActive(editor);
    stub().window.visibleTextEditors = [editor];
    await registered.get(MARKER_COMMANDS.commit)?.({
      text: "msg",
      thread: { uri, range: { start: { line: 1 } } },
    });
    assert.match(
      messages.at(-1) ?? "",
      /Committing this change failed: nothing to commit/,
    );
  });

  it("shifts the 1-based menu line down and focuses the block", async () => {
    setup();
    const editor = makeEditor({ line: 0 });
    setActive(editor);
    await registered.get(MARKER_COMMANDS.manage)?.({
      lineNumber: 3,
      uri: uri.toString(),
    });
    assert.equal(editor.selection.active.line, 2);
    assert.ok(popupCalls.includes("show"));
  });

  it("closes the popup", async () => {
    setup();
    await registered.get(MARKER_COMMANDS.close)?.();
    assert.deepEqual(popupCalls, ["close"]);
  });
});
