import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

const stub = installVscodeStub({
  env: { language: "en" },
  workspace: {
    workspaceFolders: [{ uri: { fsPath: "/repo" } }],
    getConfiguration: () => ({ get: () => undefined }),
  },
});

let getWebviewHtml: typeof import("./html.ts").getWebviewHtml;
before(async () => {
  ({ getWebviewHtml } = await import("./html.ts"));
});

const webview = {
  cspSource: "vscode-webview://abc",
  asWebviewUri: (uri: { fsPath: string }) => `webview:${uri.fsPath}`,
} as never;

const extensionUri = { fsPath: "/ext" } as never;

describe("getWebviewHtml", () => {
  it("carries the mode as a data attribute on the root element", () => {
    const html = getWebviewHtml(webview, extensionUri, "merge");
    assert.ok(html.includes('data-mode="merge"'));
  });

  it("points at the built script and stylesheet through the webview uri", () => {
    const html = getWebviewHtml(webview, extensionUri, "panel");
    assert.ok(html.includes("webview:/ext/dist/webview/assets/main.js"));
    assert.ok(html.includes("webview:/ext/dist/webview/assets/style.css"));
  });

  it("gives the script a nonce that matches the content security policy", () => {
    const html = getWebviewHtml(webview, extensionUri, "panel");
    const nonce = /nonce-([^']+)'/.exec(html)?.[1];
    assert.ok(nonce);
    assert.ok(html.includes(`nonce="${nonce}"`));
  });

  it("includes the locale and the workspace key", () => {
    const html = getWebviewHtml(webview, extensionUri, "panel");
    assert.ok(html.includes('data-locale="en"'));
    assert.ok(html.includes('data-workspace="/repo"'));
  });

  it("forwards extra data attributes and escapes their values", () => {
    const html = getWebviewHtml(webview, extensionUri, "panel", {
      title: 'a "quoted" <b>',
    });
    assert.ok(html.includes("data-title="));
    assert.ok(!html.includes("<b>"));
  });

  it("falls back to an empty workspace when no folder is open", () => {
    (stub as Record<string, unknown>).workspace = {
      workspaceFolders: [],
      getConfiguration: () => ({ get: () => undefined }),
    };
    const html = getWebviewHtml(webview, extensionUri, "panel");
    assert.ok(html.includes('data-workspace=""'));
  });
});
