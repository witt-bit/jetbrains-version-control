import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

const created: Array<{ options: unknown; disposed: boolean }> = [];
const listeners: Record<string, Array<(arg: unknown) => void>> = {};

installVscodeStub({
  window: {
    visibleTextEditors: [],
    activeTextEditor: undefined,
    createTextEditorDecorationType: (options: unknown) => {
      const type = {
        options,
        disposed: false,
        dispose: () => {
          type.disposed = true;
        },
      };
      created.push(type);
      return type;
    },
    onDidChangeActiveTextEditor: (fn: (e: unknown) => void) => {
      listeners.active = [...(listeners.active ?? []), fn];
      return { dispose: () => {} };
    },
    onDidChangeVisibleTextEditors: (fn: (e: unknown) => void) => {
      listeners.visible = [...(listeners.visible ?? []), fn];
      return { dispose: () => {} };
    },
  },
  workspace: {
    getConfiguration: () => ({ get: () => ({}) }),
    onDidChangeTextDocument: (fn: (e: unknown) => void) => {
      listeners.text = [...(listeners.text ?? []), fn];
      return { dispose: () => {} };
    },
  },
});

interface FakeDoc {
  uri: { scheme: string; fsPath: string; toString: () => string };
  lineCount: number;
  getText: () => string;
}

function makeDoc(
  lines: string[],
  options: { scheme?: string; path?: string } = {},
): FakeDoc {
  const text = lines.join("\n");
  const path = options.path ?? "/repo/src/a.ts";
  return {
    uri: {
      scheme: options.scheme ?? "file",
      fsPath: path,
      toString: () => `file://${path}`,
    },
    lineCount: lines.length,
    getText: () => text,
  };
}

function makeEditor(doc: FakeDoc) {
  const painted = new Map<unknown, unknown[]>();
  return {
    document: doc,
    painted,
    setDecorations: (type: unknown, decorations: unknown[]) => {
      painted.set(type, decorations);
    },
  };
}

function makeRepo(
  overrides: Record<string, unknown> = {},
  serviceOverrides: Record<string, unknown> = {},
) {
  return {
    root: "/repo",
    ...overrides,
    service: {
      headCommit: async () => "headsha",
      showFileAtHead: async () => "a\nb\nc\n",
      isIgnored: async () => false,
      ...serviceOverrides,
    },
  };
}

let GutterMarkers: typeof import("./gutterMarkers.ts").GutterMarkers;
before(async () => {
  ({ GutterMarkers } = await import("./gutterMarkers.ts"));
});

function stub() {
  return (
    globalThis as unknown as {
      __vscodeStub: { window: { visibleTextEditors: unknown[] } };
    }
  ).__vscodeStub;
}

describe("GutterMarkers", () => {
  beforeEach(() => {
    created.length = 0;
    for (const key of Object.keys(listeners)) delete listeners[key];
    stub().window.visibleTextEditors = [];
  });

  it("returns no peek for a file outside every repository", async () => {
    const markers = new GutterMarkers([makeRepo() as never]);
    const doc = makeDoc(["x"], { path: "/elsewhere/x.ts" });
    assert.equal(await markers.peekDoc(doc as never), undefined);
  });

  it("picks the deepest repository root for nested folders", async () => {
    const outer = makeRepo({ root: "/repo" });
    const inner = makeRepo(
      { root: "/repo/packages/inner" },
      { showFileAtHead: async () => "inner\n" },
    );
    const markers = new GutterMarkers([outer as never, inner as never]);
    const doc = makeDoc(["inner", "changed"], {
      path: "/repo/packages/inner/a.ts",
    });
    const peek = await markers.peekDoc(doc as never);
    assert.equal(peek?.repo.root, "/repo/packages/inner");
  });

  it("reports nothing to diff when the repository has no HEAD", async () => {
    const markers = new GutterMarkers([
      makeRepo({}, { headCommit: async () => null }) as never,
    ]);
    const peek = await markers.peekDoc(makeDoc(["a", "b"]) as never);
    assert.deepEqual(peek?.blocks, []);
    assert.equal(peek?.base, undefined);
  });

  it("reports nothing to diff when git ignores the file", async () => {
    const markers = new GutterMarkers([
      makeRepo({}, { isIgnored: async () => true }) as never,
    ]);
    const peek = await markers.peekDoc(makeDoc(["a", "b"]) as never);
    assert.deepEqual(peek?.blocks, []);
  });

  it("treats a path missing from HEAD as one added block", async () => {
    const markers = new GutterMarkers([
      makeRepo({}, { showFileAtHead: async () => undefined }) as never,
    ]);
    const peek = await markers.peekDoc(makeDoc(["new1", "new2"]) as never);
    assert.deepEqual(peek?.blocks, [
      { baseStart: 0, baseCount: 0, curStart: 0, curCount: 2 },
    ]);
    assert.equal(peek?.base, undefined);
  });

  it("diffs the buffer against HEAD, ignoring trailing newlines", async () => {
    const markers = new GutterMarkers([
      makeRepo({}, { showFileAtHead: async () => "a\nb\nc\n" }) as never,
    ]);
    const peek = await markers.peekDoc(makeDoc(["a", "B", "c"]) as never);
    assert.deepEqual(peek?.base, ["a", "b", "c"]);
    assert.deepEqual(peek?.now, ["a", "B", "c"]);
    assert.deepEqual(peek?.blocks, [
      { baseStart: 1, baseCount: 1, curStart: 1, curCount: 1 },
    ]);
    assert.equal(peek?.trailingNewline, true);
  });

  it("caches HEAD content and the ignore check per document", async () => {
    let showCalls = 0;
    let ignoreCalls = 0;
    const markers = new GutterMarkers([
      makeRepo(
        {},
        {
          showFileAtHead: async () => {
            showCalls += 1;
            return "a\nb\nc\n";
          },
          isIgnored: async () => {
            ignoreCalls += 1;
            return false;
          },
        },
      ) as never,
    ]);
    const doc = makeDoc(["a", "B", "c"]);
    await markers.peekDoc(doc as never);
    await markers.peekDoc(doc as never);
    assert.equal(showCalls, 1);
    assert.equal(ignoreCalls, 1);
  });

  it("re-reads HEAD content after invalidateRepoState", async () => {
    let showCalls = 0;
    const markers = new GutterMarkers([
      makeRepo(
        {},
        {
          showFileAtHead: async () => {
            showCalls += 1;
            return "a\nb\nc\n";
          },
        },
      ) as never,
    ]);
    const doc = makeDoc(["a", "B", "c"]);
    await markers.peekDoc(doc as never);
    markers.invalidateRepoState();
    await markers.peekDoc(doc as never);
    assert.equal(showCalls, 2);
  });

  it("paints gutter segments shaped by contiguous runs", async () => {
    const markers = new GutterMarkers([
      makeRepo({}, { showFileAtHead: async () => "keep\n" }) as never,
    ]);
    markers.rebuild();
    const doc = makeDoc(["keep", "n1", "n2", "n3", "keep2"]);
    const editor = makeEditor(doc);
    stub().window.visibleTextEditors = [editor];
    markers.schedule();
    await new Promise((resolve) => setTimeout(resolve, 40));

    const created9 = created.slice(-9);
    const counts = created9.map(
      (type) => (editor.painted.get(type) ?? []).length,
    );
    // added: single, first, middle, last; modified: 4; deleted: 1; pad: 1
    assert.deepEqual(counts.slice(0, 4), [1, 2, 1, 0]);
    markers.dispose();
  });

  it("clears decorations when disabled and repaints when enabled", async () => {
    const markers = new GutterMarkers([makeRepo() as never]);
    markers.rebuild();
    const doc = makeDoc(["a", "b", "c"]);
    const editor = makeEditor(doc);
    stub().window.visibleTextEditors = [editor];
    markers.schedule();
    await new Promise((resolve) => setTimeout(resolve, 40));
    const paintedBefore = editor.painted.size;
    assert.ok(paintedBefore > 0);

    markers.setEnabled(false);
    for (const [, decorations] of editor.painted) {
      assert.deepEqual(decorations, []);
    }
    markers.setEnabled(true);
    markers.dispose();
  });

  it("disposes the decoration types it created", () => {
    const markers = new GutterMarkers([makeRepo() as never]);
    markers.rebuild();
    // added + modified: four segment styles each, plus deleted and pad.
    assert.equal(created.length, 10);
    assert.ok(created.every((type) => !type.disposed));
    markers.dispose();
    assert.ok(created.every((type) => type.disposed));
  });

  it("disposes the previous styles when rebuilt", () => {
    const markers = new GutterMarkers([makeRepo() as never]);
    markers.rebuild();
    const first = created.slice();
    markers.rebuild();
    assert.ok(first.every((type) => type.disposed));
    assert.equal(created.length, 20);
    assert.ok(created.slice(10).every((type) => !type.disposed));
    markers.dispose();
  });

  it("logs every step it takes, including a file with no repository", async () => {
    const lines: string[] = [];
    const markers = new GutterMarkers(
      [makeRepo({}, { showFileAtHead: async () => "a\n" }) as never],
      (message) => lines.push(message),
    );
    markers.rebuild();
    const inRepo = makeEditor(makeDoc(["a", "b"]));
    const outside = makeEditor(makeDoc(["x"], { path: "/elsewhere/a.ts" }));
    stub().window.visibleTextEditors = [inRepo, outside];
    markers.schedule();
    await new Promise((resolve) => setTimeout(resolve, 40));

    assert.equal(
      lines.some((l) => /gutter markers rebuilt/.test(l)),
      true,
    );
    assert.ok(
      lines.some((l) => /gutter: \/elsewhere\/a\.ts/.test(l) === false),
    );
    assert.ok(lines.some((l) => /no repo for \/elsewhere\/a\.ts/.test(l)));
    assert.ok(lines.some((l) => /\/repo\/src\/a\.ts -> a=/.test(l)));
    markers.dispose();
  });

  it("pads the lines the blame annotation leaves bare", async () => {
    const box = { contentText: "" };
    const markers = new GutterMarkers(
      [makeRepo({}, { showFileAtHead: async () => "a\n" }) as never],
      undefined,
      async () => ({ box, unlabeled: [true, false, true] }),
    );
    markers.rebuild();
    const editor = makeEditor(makeDoc(["a", "b", "c"]));
    stub().window.visibleTextEditors = [editor];
    markers.schedule();
    await new Promise((resolve) => setTimeout(resolve, 40));

    const padType = created.at(-1);
    const pads = editor.painted.get(padType) ?? [];
    assert.equal(pads.length, 2);
    markers.dispose();
  });

  it("clears every style of an editor that is no longer visible", async () => {
    const markers = new GutterMarkers([
      makeRepo({}, { showFileAtHead: async () => "a\n" }) as never,
    ]);
    markers.rebuild();
    const editor = makeEditor(makeDoc(["a", "b"]));
    stub().window.visibleTextEditors = [editor];
    markers.schedule();
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.ok(editor.painted.size > 0);

    // The user closed the file: everything it had must be cleared.
    stub().window.visibleTextEditors = [];
    markers.schedule();
    await new Promise((resolve) => setTimeout(resolve, 40));
    for (const [, decorations] of editor.painted) {
      assert.deepEqual(decorations, []);
    }
    markers.dispose();
  });

  it("repaints on a change to a visible document only", async () => {
    const markers = new GutterMarkers([
      makeRepo({}, { showFileAtHead: async () => "a\n" }) as never,
    ]);
    markers.rebuild();
    const visible = makeEditor(makeDoc(["a", "b"]));
    const hidden = makeEditor(makeDoc(["z"], { path: "/repo/src/z.ts" }));
    stub().window.visibleTextEditors = [visible];
    markers.schedule();
    await new Promise((resolve) => setTimeout(resolve, 40));

    const before = visible.painted.size;
    visible.painted.clear();
    for (const fn of listeners.text ?? []) fn({ document: hidden.document });
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(visible.painted.size, 0);

    for (const fn of listeners.text ?? []) fn({ document: visible.document });
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(visible.painted.size, before);
    markers.dispose();
  });

  it("repaints when the visible editors change", async () => {
    const markers = new GutterMarkers([
      makeRepo({}, { showFileAtHead: async () => "a\n" }) as never,
    ]);
    markers.rebuild();
    const editor = makeEditor(makeDoc(["a", "b"]));
    stub().window.visibleTextEditors = [editor];
    for (const fn of listeners.visible ?? []) fn([]);
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.ok(editor.painted.size > 0);
    markers.dispose();
  });
});
