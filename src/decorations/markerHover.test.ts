import assert from "node:assert/strict";
import fsSync from "node:fs";
import path from "node:path";
import { before, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

const stub = installVscodeStub({
  window: { activeColorTheme: { kind: 2 } },
});

let hoverFor: typeof import("./markerHover.ts").hoverFor;
let loadMarkerIcons: typeof import("./markerHover.ts").loadMarkerIcons;
before(async () => {
  ({ hoverFor, loadMarkerIcons } = await import("./markerHover.ts"));
});

const uri = {
  toString: () => "file:///repo/a.ts",
  fsPath: "/repo/a.ts",
} as never;

function card(overrides: Record<string, unknown> = {}) {
  return {
    state: "modified",
    from: 3,
    to: 5,
    added: ["const x = 1;"],
    removed: ["const x = 0;"],
    languageId: "typescript",
    actions: ["prev", "next", "rollback", "showDiff", "copy"],
    ...overrides,
  } as never;
}

describe("hoverFor", () => {
  it("renders an icon-button link for every action", () => {
    const md = hoverFor(card(), uri);
    for (const command of [
      "jgc.marker.prevChange",
      "jgc.marker.nextChange",
      "jgc.marker.rollbackLines",
      "jgc.marker.showDiffForLines",
      "jgc.marker.copyBlock",
    ]) {
      assert.ok(md.value.includes(`command:${command}`), command);
    }
  });

  it("passes the 0-based line and the uri as command arguments", () => {
    const md = hoverFor(card({ from: 1, to: 1 }), uri);
    const expected = encodeURIComponent(
      JSON.stringify([0, "file:///repo/a.ts"]),
    );
    assert.ok(md.value.includes(`?${expected}`));
  });

  it("marks the card trusted and allows html", () => {
    const md = hoverFor(card(), uri);
    assert.equal(md.isTrusted, true);
    assert.equal(md.supportHtml, true);
  });

  it("shows the line span and the state colour", () => {
    const md = hoverFor(card({ from: 3, to: 5 }), uri);
    assert.ok(md.value.includes("lines 3–5"));
    assert.ok(md.value.includes("modifiedResourceForeground"));
  });

  it("uses the singular label for a one-line block", () => {
    const md = hoverFor(card({ from: 7, to: 7 }), uri);
    assert.ok(md.value.includes("line 7"));
    assert.ok(!md.value.includes("lines 7"));
  });

  it("previews both the removed and the added code for a modification", () => {
    const md = hoverFor(card(), uri);
    assert.ok(md.value.includes("```typescript\nconst x = 0;\n```"));
    assert.ok(md.value.includes("```typescript\nconst x = 1;\n```"));
  });

  it("previews only the removed code for a deletion", () => {
    const md = hoverFor(card({ state: "deleted", added: [] }), uri);
    assert.ok(md.value.includes("const x = 0;"));
    assert.ok(md.value.includes("(in HEAD)"));
  });

  it("shows no preview for an insertion", () => {
    const md = hoverFor(card({ state: "added", removed: [] }), uri);
    assert.ok(!md.value.includes("```"));
  });

  it("uses a fence longer than any backtick run in the code", () => {
    const md = hoverFor(
      card({ removed: ["```", "const y = 2;"], added: [] }),
      uri,
    );
    assert.ok(md.value.includes("````typescript"));
  });

  it("falls back to the inline icon set before the bundled icons load", () => {
    (stub as Record<string, unknown>).window = {
      activeColorTheme: { kind: 1 },
    };
    const md = hoverFor(card(), uri);
    assert.ok(md.value.includes("data:image/svg+xml,"));
  });

  it("inlines the bundled JetBrains icons once they are loaded", () => {
    // The tests run from the repository root (see the `test:unit` script).
    loadMarkerIcons(process.cwd());

    // Kind 2 is Dark: the dark variant has to be the one embedded.
    const dark = hoverFor(card(), uri).value;
    assert.match(dark, /data:image\/svg\+xml;base64,/);
    const darkIcon = dark.match(/base64,([^"')]+)/)?.[1];
    assert.ok(darkIcon);
    const light = fsSync
      .readFileSync(path.join(process.cwd(), "images", "icons", "diff.svg"))
      .toString("base64");
    assert.notEqual(darkIcon, light);

    (stub as Record<string, unknown>).window = {
      activeColorTheme: { kind: 1 },
    };
    const lightMd = hoverFor(card(), uri).value;
    assert.ok(lightMd.includes(light));
  });
});
