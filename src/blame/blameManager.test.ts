import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import type { BlameLine } from "../git/types.ts";
import { installVscodeStub } from "../test/vscodeStub.ts";

interface FakeOption {
  range: unknown;
  hoverMessage?: unknown;
  renderOptions?: {
    before?: {
      contentText?: string;
      contentIconPath?: unknown;
      color?: string;
      backgroundColor?: string;
    };
  };
}

interface FakeEditor {
  document: {
    uri: {
      scheme: string;
      fsPath: string;
      path: string;
      query: string;
      toString(): string;
    };
    lineCount: number;
    lineAt(index: number): { text: string; range: { start: Pos; end: Pos } };
  };
  setDecorations(type: unknown, options: FakeOption[]): void;
  rendered: FakeOption[][];
}

type Pos = { line: number; character: number };

const createdTypes: Array<{ disposed: boolean; dispose(): void }> = [];
const messages: string[] = [];
const executed: string[] = [];
const broadcast: Array<{ event: string; data: unknown }> = [];
const listeners: Record<string, Array<(...args: unknown[]) => void>> = {};
const settings: Record<string, unknown> = {};

function on(name: string) {
  return (cb: (...args: unknown[]) => void) => {
    if (!listeners[name]) listeners[name] = [];
    listeners[name].push(cb);
    return { dispose: () => {} };
  };
}

const stub = installVscodeStub({
  window: {
    createTextEditorDecorationType: () => {
      const type = {
        disposed: false,
        dispose() {
          this.disposed = true;
        },
      };
      createdTypes.push(type);
      return type;
    },
    activeColorTheme: { kind: 2 },
    activeTextEditor: undefined,
    visibleTextEditors: [],
    showInformationMessage: async (message: string) => {
      messages.push(message);
      return undefined;
    },
    onDidChangeTextEditorSelection: on("selection"),
    onDidChangeActiveTextEditor: on("activeEditor"),
    onDidChangeActiveColorTheme: on("theme"),
  },
  workspace: {
    getConfiguration: (section: string) => ({
      get: (key: string, fallback: unknown) =>
        settings[`${section}.${key}`] ?? fallback,
    }),
    onDidSaveTextDocument: on("save"),
    onDidCloseTextDocument: on("close"),
    onDidChangeConfiguration: on("config"),
  },
  commands: {
    executeCommand: async (command: string) => {
      executed.push(command);
      return undefined;
    },
  },
});

let BlameManager: typeof import("./blameManager.ts").BlameManager;
let formatBlameDate: typeof import("./blameManager.ts").formatBlameDate;
before(async () => {
  ({ BlameManager, formatBlameDate } = await import("./blameManager.ts"));
});

function makeEditor(
  fsPath: string,
  lines: string[],
  options: { scheme?: string; query?: string; path?: string } = {},
): FakeEditor {
  const scheme = options.scheme ?? "file";
  const query = options.query ?? "";
  const uri = {
    scheme,
    fsPath,
    path: options.path ?? fsPath,
    query,
    toString: () =>
      `${scheme}://${options.path ?? fsPath}${query ? `?${query}` : ""}`,
  };
  const editor: FakeEditor = {
    document: {
      uri,
      lineCount: lines.length,
      lineAt(index: number) {
        const text = lines[index] ?? "";
        return {
          text,
          range: {
            start: { line: index, character: 0 },
            end: { line: index, character: text.length },
          },
        };
      },
    },
    rendered: [],
    setDecorations(_type: unknown, opts: FakeOption[]) {
      editor.rendered.push(opts);
    },
  };
  return editor;
}

function blame(line: number, overrides: Partial<BlameLine> = {}): BlameLine {
  return {
    hash: "a".repeat(40),
    shortHash: "aaaaaaaa",
    authorName: "Ada Lovelace",
    authorEmail: "ada@example.com",
    authorTime: 1_700_000_000,
    authorDate: "2023/11/14",
    lineNumber: line,
    summary: "Add the engine",
    uncommitted: false,
    ...overrides,
  };
}

function makeService(
  impl: Partial<Record<"blame" | "blameAt", unknown>> = {},
  root = "/repo",
) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const service = {
    blame: async (...args: unknown[]) => {
      calls.push({ method: "blame", args });
      if (impl.blame instanceof Error) throw impl.blame;
      return (impl.blame as BlameLine[] | undefined) ?? [];
    },
    blameAt: async (...args: unknown[]) => {
      calls.push({ method: "blameAt", args });
      if (impl.blameAt instanceof Error) throw impl.blameAt;
      return (impl.blameAt as BlameLine[] | undefined) ?? [];
    },
  };
  return { entry: { root, service }, service, calls, root };
}

function makeRouter() {
  return {
    broadcastEvent: (event: string, data: unknown) => {
      broadcast.push({ event, data });
    },
  };
}

function manager(
  services: Array<{ root: string; service: unknown }>,
  onChange?: () => void,
) {
  const m = new BlameManager(
    services as never,
    makeRouter() as never,
    onChange,
  );
  return m;
}

const labels = (opts: FakeOption[]) =>
  opts
    .map((o) => o.renderOptions?.before?.contentText)
    .filter((t): t is string => typeof t === "string");

describe("BlameManager", () => {
  beforeEach(() => {
    createdTypes.length = 0;
    messages.length = 0;
    executed.length = 0;
    broadcast.length = 0;
    for (const key of Object.keys(settings)) delete settings[key];
    (stub as Record<string, unknown>).window = {
      ...(stub.window as Record<string, unknown>),
      activeTextEditor: undefined,
      visibleTextEditors: [],
      activeColorTheme: { kind: 2 },
    };
  });

  it("does nothing without an editor", async () => {
    const { entry } = makeService();
    const m = manager([entry]);
    await m.annotate();
    assert.deepEqual(createdTypes, []);
  });

  it("ignores documents that are not files or git content", async () => {
    const { entry } = makeService();
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["x"], { scheme: "untitled" });
    await m.annotate(editor as never);
    assert.deepEqual(createdTypes, []);
  });

  it("reports a file outside every workspace folder", async () => {
    const m = manager([]);
    const editor = makeEditor("/repo/a.ts", ["x"]);
    stub.window = {
      ...(stub.window as Record<string, unknown>),
      activeColorTheme: { kind: 2 },
      showInformationMessage: async (message: string) => {
        messages.push(message);
      },
    };
    await m.annotate(editor as never);
    assert.deepEqual(messages, ["JGC: File is outside any workspace folder."]);
  });

  it("reports a virtual side that has no revision to blame", async () => {
    const { entry } = makeService();
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["x"], {
      scheme: "git-brains",
      query: "ref=empty&path=a.ts",
    });
    await m.annotate(editor as never);
    assert.deepEqual(messages, [
      "JGC: This side of the diff has no git revision to blame.",
    ]);
  });

  it("reports a file whose blame failed", async () => {
    const { entry } = makeService({ blame: new Error("no such file") });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["x"]);
    await m.annotate(editor as never);
    assert.match(messages[0], /no Git blame history/);
  });

  it("stops when blame returns nothing", async () => {
    const { entry } = makeService({ blame: [] });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["x"]);
    await m.annotate(editor as never);
    assert.deepEqual(createdTypes, []);
  });

  it("labels committed lines and blanks uncommitted ones", async () => {
    const { entry, calls } = makeService({
      blame: [blame(1), blame(2, { uncommitted: true, hash: "0".repeat(40) })],
    });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one", "two"]);
    await m.annotate(editor as never);

    assert.deepEqual(calls[0].args, ["a.ts"]);
    assert.equal(createdTypes.length, 1);
    const opts = editor.rendered[0];
    assert.equal(opts.length, 2);
    // Default columns are date + author.
    assert.equal(
      opts[0].renderOptions?.before?.contentText?.trim(),
      `${formatBlameDate(1_700_000_000, "yyyy-MM-dd HH:mm")} Ada Lovelace`,
    );
    // One commit means a zero-length age span: the heat map falls back to its
    // dimmest stop, wrapped as a translucent background.
    assert.equal(
      opts[0].renderOptions?.before?.backgroundColor,
      "rgba(139, 148, 158, 0.16)",
    );
    // Uncommitted: reserved box, no text, never a hover.
    assert.equal(opts[1].renderOptions?.before?.contentText, undefined);
    assert.equal(opts[1].hoverMessage, undefined);
  });

  it("reserves the column on lines with no blame and skips empty lines", async () => {
    const { entry } = makeService({ blame: [blame(1)] });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one", "", "three"]);
    await m.annotate(editor as never);
    const opts = editor.rendered[0];
    // Empty line 2 gets no attachment at all; line 3 gets an empty box.
    assert.equal(opts.length, 2);
    assert.equal(opts[1].renderOptions?.before?.contentText, undefined);
    assert.ok(opts[1].renderOptions?.before?.contentIconPath);
  });

  it("blames the revision a virtual document shows", async () => {
    const { entry, calls } = makeService({ blameAt: [blame(1)] });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one"], {
      scheme: "git-brains",
      query: "ref=abc123&path=src/a.ts",
      path: "a.ts",
    });
    await m.annotate(editor as never);
    assert.deepEqual(calls[0], { method: "blameAt", args: ["abc123", "a.ts"] });
  });

  it("honours the configured columns and name style", async () => {
    settings["jgc.blame.columns"] = ["revision", "date", "author"];
    settings["jgc.blame.nameStyle"] = "initials";
    settings["jgc.blame.dateFormat"] = "yyyy/MM/dd";
    const { entry } = makeService({ blame: [blame(1)] });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one"]);
    await m.annotate(editor as never);
    assert.equal(
      editor.rendered[0][0].renderOptions?.before?.contentText?.trim(),
      `aaaaaaaa ${formatBlameDate(1_700_000_000, "yyyy/MM/dd")} AL`,
    );
  });

  it("prints commit numbers when asked", async () => {
    settings["jgc.blame.columns"] = ["commitNumber"];
    const { entry } = makeService({
      blame: [
        blame(1, { hash: "1".repeat(40), authorTime: 200 }),
        blame(2, { hash: "2".repeat(40), authorTime: 100 }),
      ],
    });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one", "two"]);
    await m.annotate(editor as never);
    assert.deepEqual(labels(editor.rendered[0]), ["1", "2"]);
  });

  it("uses a fixed colour when colours are hidden", async () => {
    settings["jgc.blame.colorMode"] = "hide";
    settings["jgc.blame.foregroundColorDark"] = "#123456";
    const { entry } = makeService({ blame: [blame(1)] });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one"]);
    await m.annotate(editor as never);
    assert.equal(editor.rendered[0][0].renderOptions?.before?.color, "#123456");
  });

  it("colours by author and gives each author a distinct hue", async () => {
    settings["jgc.blame.colorMode"] = "author";
    const { entry } = makeService({
      blame: [
        blame(1),
        blame(2, {
          hash: "b".repeat(40),
          authorName: "Grace Hopper",
          authorEmail: "grace@example.com",
          authorTime: 1_600_000_000,
        }),
      ],
    });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one", "two"]);
    await m.annotate(editor as never);
    const colors = editor.rendered[0].map(
      (o) => o.renderOptions?.before?.color,
    );
    assert.match(colors[0] ?? "", /^#[0-9a-f]{6}$/);
    assert.notEqual(colors[0], colors[1]);
  });

  it("reuses the decoration type when re-annotating", async () => {
    const { entry } = makeService({ blame: [blame(1)] });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one"]);
    await m.annotate(editor as never);
    await m.annotate(editor as never);
    assert.equal(createdTypes.length, 1);
    assert.equal(editor.rendered.length, 2);
  });

  it("toggles an annotation off and back on", async () => {
    let changes = 0;
    const { entry } = makeService({ blame: [blame(1)] });
    const m = manager([entry], () => changes++);
    const editor = makeEditor("/repo/a.ts", ["one"]);
    await m.toggle(editor as never);
    assert.equal(createdTypes.length, 1);
    await m.toggle(editor as never);
    assert.equal(createdTypes[0].disposed, true);
    assert.equal(changes, 2);
  });

  it("says so when there is nothing to clear", async () => {
    const m = manager([]);
    m.clear();
    assert.deepEqual(messages, ["JGC: No active annotation to clear."]);
  });

  it("clears the annotation of the given editor", async () => {
    const { entry } = makeService({ blame: [blame(1)] });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one"]);
    await m.annotate(editor as never);
    m.clear(editor as never);
    assert.equal(createdTypes[0].disposed, true);
  });

  it("pads only the lines the annotation leaves bare", async () => {
    const { entry } = makeService({ blame: [blame(1), blame(2)] });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one", "two"]);
    await m.annotate(editor as never);

    const same = await m.padFor(
      editor.document.uri as never,
      editor.document as never,
    );
    assert.deepEqual(same?.unlabeled, [false, false]);

    const grown = makeEditor("/repo/a.ts", ["one", "two", "three"]);
    const taller = await m.padFor(
      grown.document.uri as never,
      grown.document as never,
    );
    assert.deepEqual(taller?.unlabeled, [false, false, true]);
  });

  it("has nothing to pad for an unannotated document", async () => {
    const m = manager([]);
    const editor = makeEditor("/repo/a.ts", ["one"]);
    assert.equal(
      await m.padFor(editor.document.uri as never, editor.document as never),
      undefined,
    );
  });

  it("jumps to the graph when line zero of a blamed line is clicked", async () => {
    const { entry } = makeService({ blame: [blame(2)] });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one", "two"]);
    await m.annotate(editor as never);

    m.handleSelectionChange({
      textEditor: editor,
      kind: 1,
      selections: [{ active: { line: 1, character: 0 } }],
    } as never);
    assert.deepEqual(executed, []);

    m.handleSelectionChange({
      textEditor: editor,
      kind: 2,
      selections: [{ active: { line: 1, character: 3 } }],
    } as never);
    assert.deepEqual(executed, []);

    m.handleSelectionChange({
      textEditor: editor,
      kind: 2,
      selections: [{ active: { line: 1, character: 0 } }],
    } as never);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(executed, ["git-brains.gitLog.focus"]);
    assert.deepEqual(broadcast, [
      { event: "focusCommitInGraph", data: { hash: "a".repeat(40) } },
    ]);
  });

  it("remembers the editor of the last selection for later commands", async () => {
    const { entry } = makeService({ blame: [blame(1)] });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one"]);
    m.handleSelectionChange({
      textEditor: editor,
      kind: 1,
      selections: [{ active: { line: 0, character: 0 } }],
    } as never);
    await m.annotate();
    assert.equal(createdTypes.length, 1);
  });

  it("re-renders when the annotated editor becomes active again", async () => {
    const { entry } = makeService({ blame: [blame(1)] });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one"]);
    m.register();
    await m.annotate(editor as never);

    for (const cb of listeners.activeEditor ?? []) cb(editor);
    assert.equal(editor.rendered.length, 2);
  });

  it("re-annotates on save, on config change and on theme change", async () => {
    const { entry, calls } = makeService({ blame: [blame(1)] });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one"]);
    stub.window = {
      ...(stub.window as Record<string, unknown>),
      visibleTextEditors: [editor],
    };
    m.register();
    await m.annotate(editor as never);
    assert.equal(calls.length, 1);

    for (const cb of listeners.save ?? []) cb(editor.document);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(calls.length, 2);

    for (const cb of listeners.theme ?? []) cb();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(calls.length, 3);

    for (const cb of listeners.config ?? [])
      cb({
        affectsConfiguration: (key: string) => key === "jgc.blame",
      });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(calls.length, 4);
  });

  it("drops the annotation when the document closes", async () => {
    const { entry } = makeService({ blame: [blame(1)] });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one"]);
    m.register();
    await m.annotate(editor as never);
    for (const cb of listeners.close ?? []) cb(editor.document);
    assert.equal(createdTypes[0].disposed, true);
  });

  it("disposes every decoration type and listener", async () => {
    const { entry } = makeService({ blame: [blame(1)] });
    const m = manager([entry]);
    const editor = makeEditor("/repo/a.ts", ["one"]);
    m.register();
    await m.annotate(editor as never);
    m.dispose();
    assert.equal(createdTypes[0].disposed, true);
  });

  it("prefers the repository whose root contains the file", async () => {
    const outer = makeService({ blame: [blame(1)] }, "/repo");
    const inner = makeService({ blame: [blame(1)] }, "/other");
    const m = manager([outer.entry, inner.entry]);
    const editor = makeEditor("/other/a.ts", ["one"]);
    await m.annotate(editor as never);
    assert.equal(outer.calls.length, 0);
    assert.equal(inner.calls.length, 1);
  });
});
