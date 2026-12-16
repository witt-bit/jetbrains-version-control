import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

const stub = installVscodeStub({
  window: { activeColorTheme: { kind: 2 } },
  workspace: {
    getConfiguration: () => ({ get: () => ({}) }),
  },
});

let readStateColor: typeof import("./palette.ts").readStateColor;
before(async () => {
  ({ readStateColor } = await import("./palette.ts"));
});

function setColorCustomizations(
  raw: Record<string, unknown> | undefined,
  kind = 2,
): void {
  (stub as Record<string, unknown>).window = { activeColorTheme: { kind } };
  (stub as Record<string, unknown>).workspace = {
    getConfiguration: () => ({ get: () => raw }),
  };
}

describe("readStateColor", () => {
  it("falls back to the declared default when nothing is configured", () => {
    setColorCustomizations(undefined);
    assert.equal(readStateColor("added"), "#6bae71");
    assert.equal(readStateColor("conflict"), "#de6b66");
  });

  it("reads a top-level jgc.decoration.<state> customization", () => {
    setColorCustomizations({ "jgc.decoration.modified": "#123456" });
    assert.equal(readStateColor("modified"), "#123456");
  });

  it("flattens theme-scoped entries", () => {
    setColorCustomizations({
      "[Dark+]": { "jgc.decoration.added": "#00ff00" },
    });
    assert.equal(readStateColor("added"), "#00ff00");
  });

  it("lets a top-level value win over a theme-scoped one", () => {
    setColorCustomizations({
      "jgc.decoration.added": "#111111",
      "[Dark+]": { "jgc.decoration.added": "#222222" },
    });
    assert.equal(readStateColor("added"), "#111111");
  });

  it("ignores a value that is not a colour", () => {
    setColorCustomizations({ "jgc.decoration.added": "red" });
    assert.equal(readStateColor("added"), "#6bae71");
  });

  it("ignores non-string, non-object entries", () => {
    setColorCustomizations({ "jgc.decoration.added": 42 });
    assert.equal(readStateColor("added"), "#6bae71");
  });
});
