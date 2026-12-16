import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

const controllers: Array<{
  id: string;
  label: string;
  options: unknown;
  threads: unknown[];
  disposed: boolean;
  createCommentThread: (
    uri: unknown,
    range: unknown,
    comments: unknown[],
  ) => unknown;
}> = [];
const executed: unknown[][] = [];
let changeListener: ((event: unknown) => void) | undefined;
let selectionListener: ((event: unknown) => void) | undefined;
let listenersDisposed = 0;

installVscodeStub({
  window: {
    onDidChangeTextEditorSelection: (fn: (event: unknown) => void) => {
      selectionListener = fn;
      return { dispose: () => (listenersDisposed += 1) };
    },
  },
  workspace: {
    onDidChangeTextDocument: (fn: (event: unknown) => void) => {
      changeListener = fn;
      return { dispose: () => (listenersDisposed += 1) };
    },
  },
  commands: {
    executeCommand: async (...args: unknown[]) => {
      executed.push(args);
      return undefined;
    },
  },
  comments: {
    createCommentController: (id: string, label: string) => {
      const controller = {
        id,
        label,
        options: undefined as unknown,
        threads: [] as unknown[],
        disposed: false,
        createCommentThread(uri: unknown, range: unknown, comments: unknown[]) {
          const thread = {
            uri,
            range,
            comments,
            canReply: false,
            contextValue: undefined as string | undefined,
            collapsibleState: undefined as number | undefined,
            disposed: false,
            dispose() {
              thread.disposed = true;
            },
          };
          controller.threads.push(thread);
          return thread;
        },
        dispose() {
          controller.disposed = true;
        },
      };
      controllers.push(controller);
      return controller;
    },
  },
});

let createMarkerPopup: typeof import("./markerPopup.ts").createMarkerPopup;
before(async () => {
  ({ createMarkerPopup } = await import("./markerPopup.ts"));
});

const uri = {
  fsPath: "/repo/a.ts",
  toString: () => "file:///repo/a.ts",
};

function lastThread() {
  return controllers.at(-1)?.threads.at(-1) as
    | {
        uri: unknown;
        range: { start: { line: number; character: number } };
        comments: unknown[];
        canReply: boolean;
        contextValue?: string;
        collapsibleState?: number;
        disposed: boolean;
      }
    | undefined;
}

function lastVisibleContext() {
  const call = executed.filter((args) => args[0] === "setContext").at(-1);
  return call?.[2];
}

describe("createMarkerPopup", () => {
  beforeEach(() => {
    controllers.length = 0;
    executed.length = 0;
    listenersDisposed = 0;
    changeListener = undefined;
    selectionListener = undefined;
  });

  it("creates one comment controller with a commit-message reply box", () => {
    createMarkerPopup();
    assert.equal(controllers.length, 1);
    assert.equal(controllers[0]?.id, "jgc.markerPopup");
    assert.equal(controllers[0]?.label, "Manage Selection");
    assert.deepEqual(controllers[0]?.options, {
      prompt: "Commit message…",
      placeHolder: "Commit message for this change",
    });
  });

  it("shows a reply-enabled preview thread on the block's first line", () => {
    const popup = createMarkerPopup();
    popup.show(uri as never, 4, 6, { value: "card" } as never);
    const thread = lastThread();
    assert.ok(thread);
    assert.equal(thread.uri, uri);
    assert.equal(thread.range.start.line, 4);
    assert.equal(thread.canReply, true);
    assert.equal(thread.contextValue, "jgc.markerPopup");
    assert.equal(thread.collapsibleState, 1);
    assert.deepEqual(thread.comments, [
      { body: { value: "card" }, author: { name: "" }, mode: 1 },
    ]);
    assert.equal(lastVisibleContext(), true);
  });

  it("replaces the previous thread when shown again", () => {
    const popup = createMarkerPopup();
    popup.show(uri as never, 1, 2, { value: "one" } as never);
    const first = lastThread();
    popup.show(uri as never, 5, 5, { value: "two" } as never);
    assert.equal(first?.disposed, true);
    assert.equal(controllers[0]?.threads.length, 2);
    assert.equal(lastThread()?.range.start.line, 5);
  });

  it("closes the thread and clears the visibility context", () => {
    const popup = createMarkerPopup();
    popup.show(uri as never, 1, 2, { value: "one" } as never);
    popup.close();
    assert.equal(lastThread()?.disposed, true);
    assert.equal(lastVisibleContext(), false);
  });

  it("does nothing when closed while no thread is open", () => {
    const popup = createMarkerPopup();
    popup.close();
    assert.deepEqual(executed, []);
  });

  it("closes when the card's document changes", () => {
    const popup = createMarkerPopup();
    popup.show(uri as never, 1, 2, { value: "one" } as never);
    changeListener?.({
      document: { uri: { toString: () => "file:///other" } },
    });
    assert.equal(lastThread()?.disposed, false);
    changeListener?.({ document: { uri } });
    assert.equal(lastThread()?.disposed, true);
  });

  it("closes when the caret moves outside the block", () => {
    const popup = createMarkerPopup();
    popup.show(uri as never, 4, 6, { value: "one" } as never);
    selectionListener?.({
      textEditor: { document: { uri } },
      selections: [{ active: { line: 5 } }],
    });
    assert.equal(lastThread()?.disposed, false);
    selectionListener?.({
      textEditor: { document: { uri } },
      selections: [{ active: { line: 7 } }],
    });
    assert.equal(lastThread()?.disposed, true);
  });

  it("ignores selections in other documents", () => {
    const popup = createMarkerPopup();
    popup.show(uri as never, 4, 6, { value: "one" } as never);
    selectionListener?.({
      textEditor: { document: { uri: { toString: () => "file:///other" } } },
      selections: [{ active: { line: 9 } }],
    });
    assert.equal(lastThread()?.disposed, false);
  });

  it("disposes the listeners and the controller", () => {
    const popup = createMarkerPopup();
    popup.show(uri as never, 1, 2, { value: "one" } as never);
    popup.dispose();
    assert.equal(listenersDisposed, 2);
    assert.equal(controllers[0]?.disposed, true);
    assert.equal(lastThread()?.disposed, true);
  });
});
