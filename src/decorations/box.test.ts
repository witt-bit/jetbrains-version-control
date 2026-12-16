import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

const stub = installVscodeStub({
  window: { activeColorTheme: { kind: 2 } },
});

let box: typeof import("./box.ts");
before(async () => {
  box = await import("./box.ts");
});

describe("transparentPixelUri", () => {
  it("returns the same cached data uri every time", () => {
    const first = box.transparentPixelUri();
    const second = box.transparentPixelUri();
    assert.equal(first, second);
    assert.ok(first.toString().startsWith("data:image/png;base64,"));
  });
});

describe("blameBoxStyle", () => {
  it("reserves the column in ch and keeps the label clickable", () => {
    const style = box.blameBoxStyle(40);
    assert.ok(style.includes("min-width:40ch"));
    assert.ok(style.includes("display:inline-block"));
    assert.ok(style.includes("cursor:pointer"));
    assert.ok(style.startsWith("none;"));
  });
});

describe("blankBlameBox", () => {
  it("uses the dark background in a dark theme", () => {
    stub.window = { activeColorTheme: { kind: 2 } };
    const boxOptions = box.blankBlameBox(30);
    assert.equal(boxOptions.backgroundColor, "#1b2027");
    assert.equal(boxOptions.width, "30ch");
    assert.equal(boxOptions.height, "1lh");
    assert.ok(boxOptions.textDecoration?.includes("min-width:30ch"));
  });

  it("uses the light background in a light theme", () => {
    stub.window = { activeColorTheme: { kind: 1 } };
    const boxOptions = box.blankBlameBox(12);
    assert.equal(boxOptions.backgroundColor, "#eef1f5");
  });

  it("never reserves less than one character", () => {
    stub.window = { activeColorTheme: { kind: 1 } };
    assert.equal(box.blankBlameBox(0).width, "1ch");
  });

  it("paints the transparent pixel as the content", () => {
    const boxOptions = box.blankBlameBox(10);
    assert.equal(boxOptions.contentIconPath, box.transparentPixelUri());
  });
});
