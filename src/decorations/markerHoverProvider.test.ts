import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

const providers: Array<{ selector: unknown; provider: unknown }> = [];

installVscodeStub({
  window: { activeColorTheme: { kind: 2 } },
  languages: {
    registerHoverProvider: (selector: unknown, provider: unknown) => {
      providers.push({ selector, provider });
      return { dispose: () => {} };
    },
  },
});

let registerMarkerHoverProvider: typeof import("./markerHoverProvider.ts").registerMarkerHoverProvider;
before(async () => {
  ({ registerMarkerHoverProvider } = await import("./markerHoverProvider.ts"));
});

type Provider = {
  provideHover: (
    document: unknown,
    position: { line: number; character: number },
  ) => Promise<{ contents: { value: string }; range: unknown } | undefined>;
};

function lastProvider(): Provider {
  return providers.at(-1)?.provider as Provider;
}

const doc = {
  uri: { fsPath: "/repo/src/a.ts", toString: () => "file:///repo/src/a.ts" },
  lineCount: 10,
  languageId: "typescript",
};

function peek(overrides: Record<string, unknown> = {}) {
  return {
    repo: { root: "/repo" },
    uri: doc.uri,
    base: ["a", "b", "c"],
    now: ["a", "B", "c"],
    blocks: [{ baseStart: 1, baseCount: 1, curStart: 1, curCount: 1 }],
    trailingNewline: true,
    ...overrides,
  };
}

describe("registerMarkerHoverProvider", () => {
  beforeEach(() => {
    providers.length = 0;
  });

  it("registers for file-scheme documents", () => {
    registerMarkerHoverProvider(() => undefined);
    assert.deepEqual(providers[0]?.selector, { scheme: "file" });
  });

  it("returns nothing when there is no marker controller yet", async () => {
    registerMarkerHoverProvider(() => undefined);
    const hover = await lastProvider().provideHover(doc, {
      line: 1,
      character: 0,
    });
    assert.equal(hover, undefined);
  });

  it("returns nothing when the document has no repository", async () => {
    registerMarkerHoverProvider(
      () => ({ peekDoc: async () => undefined }) as never,
    );
    const hover = await lastProvider().provideHover(doc, {
      line: 1,
      character: 0,
    });
    assert.equal(hover, undefined);
  });

  it("returns nothing when the file has no change blocks", async () => {
    registerMarkerHoverProvider(
      () => ({ peekDoc: async () => peek({ blocks: [] }) }) as never,
    );
    const hover = await lastProvider().provideHover(doc, {
      line: 1,
      character: 0,
    });
    assert.equal(hover, undefined);
  });

  it("returns nothing for a line outside every block", async () => {
    registerMarkerHoverProvider(
      () => ({ peekDoc: async () => peek() }) as never,
    );
    const hover = await lastProvider().provideHover(doc, {
      line: 5,
      character: 0,
    });
    assert.equal(hover, undefined);
  });

  it("builds a card for the block containing the hovered line", async () => {
    registerMarkerHoverProvider(
      () => ({ peekDoc: async () => peek() }) as never,
    );
    const hover = await lastProvider().provideHover(doc, {
      line: 1,
      character: 3,
    });
    assert.ok(hover);
    assert.ok(
      hover.contents.value.includes("command:jgc.marker.rollbackLines"),
    );
    const range = hover.range as {
      start: { line: number; character: number };
      end: { line: number; character: number };
    };
    assert.equal(range.start.line, 1);
    assert.equal(range.start.character, 0);
    assert.equal(range.end.line, 1);
    assert.equal(range.end.character, 0);
  });

  it("clamps the range end to the last document line", async () => {
    registerMarkerHoverProvider(
      () =>
        ({
          peekDoc: async () =>
            peek({
              blocks: [
                { baseStart: 8, baseCount: 0, curStart: 8, curCount: 5 },
              ],
            }),
        }) as never,
    );
    const hover = await lastProvider().provideHover(doc, {
      line: 9,
      character: 0,
    });
    assert.ok(hover);
    const range = hover.range as { end: { line: number } };
    assert.equal(range.end.line, 9);
  });

  it("logs the block it resolved", async () => {
    const lines: string[] = [];
    registerMarkerHoverProvider(
      () => ({ peekDoc: async () => peek() }) as never,
      (message) => lines.push(message),
    );
    await lastProvider().provideHover(doc, { line: 1, character: 0 });
    assert.match(lines[0] ?? "", /\/repo\/src\/a\.ts line 2 -> block 2-2/);
  });

  it("uses the peek's own document uri", async () => {
    registerMarkerHoverProvider(
      () => ({ peekDoc: async () => peek() }) as never,
    );
    const hover = await lastProvider().provideHover(doc, {
      line: 1,
      character: 0,
    });
    const encoded = encodeURIComponent(
      JSON.stringify([1, "file:///repo/src/a.ts"]),
    );
    assert.ok(hover?.contents.value.includes(encoded));
  });
});
