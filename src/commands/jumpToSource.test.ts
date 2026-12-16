import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

interface StubWindow {
  tabGroups?: { activeTabGroup?: { activeTab?: { input: unknown } } };
  activeTextEditor?: unknown;
  showTextDocument?: (doc: unknown, options: unknown) => Promise<unknown>;
}

interface StubWorkspace {
  workspaceFolders?: Array<{ uri: { fsPath: string; path: string } }>;
}

const executed: unknown[][] = [];
const revealed: unknown[] = [];
let openedDoc: { uri: { toString: () => string } } | undefined;
let showTextDocumentOptions: unknown;

const defaultExecute = async (...args: unknown[]) => {
  executed.push(args);
  return undefined;
};

const stub = installVscodeStub({
  window: {},
  workspace: {
    workspaceFolders: [{ uri: { fsPath: "/repo", path: "/repo" } }],
  },
  commands: { executeCommand: defaultExecute },
}) as {
  window: StubWindow;
  workspace: StubWorkspace;
  commands: { executeCommand: (...args: unknown[]) => Promise<unknown> };
};

let TabInputTextDiff: new (a: unknown, b: unknown) => unknown;
let jumpToSourceFromDiffEditor: typeof import("./jumpToSource.ts").jumpToSourceFromDiffEditor;
before(async () => {
  const vscode = await import("vscode");
  TabInputTextDiff = (vscode as unknown as { TabInputTextDiff: never })
    .TabInputTextDiff;
  ({ jumpToSourceFromDiffEditor } = await import("./jumpToSource.ts"));
});

const uriOf = (value: string) => ({
  scheme: value.startsWith("git-brains") ? "git-brains" : "file",
  path: value.replace(/^git-brains:/, ""),
  fsPath: value.replace(/^git-brains:/, ""),
  toString: () => value,
});

function editorFor(uriValue: string, selection = "SEL", visible = ["VIS"]) {
  const doc = { uri: uriOf(uriValue) };
  return {
    document: doc,
    selection,
    visibleRanges: visible.map((v) => ({
      v,
      intersection: (other: unknown) =>
        other === "SEL" && v === "VIS" ? v : undefined,
    })),
  };
}

describe("jumpToSourceFromDiffEditor", () => {
  beforeEach(() => {
    executed.length = 0;
    revealed.length = 0;
    openedDoc = undefined;
    showTextDocumentOptions = undefined;
    stub.workspace.workspaceFolders = [
      { uri: { fsPath: "/repo", path: "/repo" } },
    ];
    stub.commands.executeCommand = defaultExecute;
    stub.window = {
      tabGroups: { activeTabGroup: { activeTab: { input: {} } } },
      activeTextEditor: undefined,
      showTextDocument: async (doc: unknown, options: unknown) => {
        openedDoc = doc as { uri: { toString: () => string } };
        showTextDocumentOptions = options;
        return {
          revealRange: (range: unknown) => revealed.push(range),
        };
      },
    };
  });

  it("returns false when the active tab is not a text diff", async () => {
    assert.equal(await jumpToSourceFromDiffEditor(), false);
  });

  it("returns false when there is no active editor", async () => {
    stub.window.tabGroups = {
      activeTabGroup: {
        activeTab: {
          input: new TabInputTextDiff(
            uriOf("git-brains:/a.ts"),
            uriOf("file:///repo/a.ts"),
          ),
        },
      },
    };
    assert.equal(await jumpToSourceFromDiffEditor(), false);
  });

  it("opens the modified side and restores the selection and viewport", async () => {
    const original = uriOf("git-brains:/a.ts");
    const modified = uriOf("file:///repo/a.ts");
    stub.window.tabGroups = {
      activeTabGroup: {
        activeTab: { input: new TabInputTextDiff(original, modified) },
      },
    };
    stub.window.activeTextEditor = editorFor("file:///repo/a.ts");
    assert.equal(await jumpToSourceFromDiffEditor(), true);
    assert.equal(executed.length, 1);
    assert.equal(executed[0]?.[0], "vscode.open");
    assert.equal(showTextDocumentOptions !== undefined, true);
    assert.equal((revealed[0] as { v: string }).v, "VIS");
  });

  it("prefers the original side when it has focus", async () => {
    const original = uriOf("git-brains:/a.ts");
    const modified = uriOf("file:///repo/a.ts");
    stub.window.tabGroups = {
      activeTabGroup: {
        activeTab: { input: new TabInputTextDiff(original, modified) },
      },
    };
    stub.window.activeTextEditor = editorFor("git-brains:/a.ts");
    assert.equal(await jumpToSourceFromDiffEditor(), true);
    const opened = executed[0]?.[1] as { path: string };
    assert.equal(opened.path, "/repo/a.ts");
  });

  it("returns false when the virtual path cannot be resolved to a folder", async () => {
    stub.workspace.workspaceFolders = [];
    const original = uriOf("git-brains:/a.ts");
    stub.window.tabGroups = {
      activeTabGroup: {
        activeTab: {
          input: new TabInputTextDiff(original, uriOf("file:///repo/a.ts")),
        },
      },
    };
    stub.window.activeTextEditor = editorFor("git-brains:/a.ts");
    assert.equal(await jumpToSourceFromDiffEditor(), false);
  });

  it("returns false for a non-file scheme that is not git-brains", async () => {
    const other = {
      scheme: "untitled",
      path: "/x.ts",
      fsPath: "/x.ts",
      toString: () => "untitled:/x.ts",
    };
    stub.window.tabGroups = {
      activeTabGroup: {
        activeTab: { input: new TabInputTextDiff(other, other) },
      },
    };
    stub.window.activeTextEditor = editorFor("untitled:/x.ts");
    assert.equal(await jumpToSourceFromDiffEditor(), false);
  });

  it("stops after opening when focus moved to a different document", async () => {
    const original = uriOf("git-brains:/a.ts");
    const modified = uriOf("file:///repo/a.ts");
    stub.window.tabGroups = {
      activeTabGroup: {
        activeTab: { input: new TabInputTextDiff(original, modified) },
      },
    };
    stub.window.activeTextEditor = editorFor("file:///repo/a.ts");
    stub.window.showTextDocument = async () => {
      throw new Error("should not be called");
    };
    stub.commands.executeCommand = async (...args: unknown[]) => {
      executed.push(args);
      stub.window.activeTextEditor = editorFor("file:///elsewhere/b.ts");
      return undefined;
    };
    assert.equal(await jumpToSourceFromDiffEditor(), true);
    assert.equal(openedDoc, undefined);
  });

  it("reveals the visible range that overlaps the selection", async () => {
    const original = uriOf("git-brains:/a.ts");
    const modified = uriOf("file:///repo/a.ts");
    stub.window.tabGroups = {
      activeTabGroup: {
        activeTab: { input: new TabInputTextDiff(original, modified) },
      },
    };
    stub.window.activeTextEditor = editorFor("file:///repo/a.ts", "SEL", [
      "TOP",
      "VIS",
    ]);
    stub.window.activeTextEditor = {
      ...editorFor("file:///repo/a.ts", "SEL", ["TOP"]),
      visibleRanges: [
        { v: "TOP", intersection: () => undefined },
        { v: "VIS", intersection: () => "VIS" },
      ],
    };
    await jumpToSourceFromDiffEditor();
    assert.equal((revealed[0] as { v: string }).v, "VIS");
  });
});
