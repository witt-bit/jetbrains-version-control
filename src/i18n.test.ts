import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { installVscodeStub } from "./test/vscodeStub.ts";

let locale = "";
let language = "en";
let changeHandler:
  | ((event: { affectsConfiguration: (key: string) => boolean }) => void)
  | null = null;

const stub = installVscodeStub({
  workspace: {
    getConfiguration: () => ({
      get: (key: string) => (key === "locale" ? locale : undefined),
    }),
    onDidChangeConfiguration: (
      cb: (event: { affectsConfiguration: (key: string) => boolean }) => void,
    ) => {
      changeHandler = cb;
      return { dispose: () => {} };
    },
  },
  env: {
    get language() {
      return language;
    },
  },
  l10n: { t: (message: string) => `l10n:${message}` },
});

let hostLocale: typeof import("./i18n.ts").hostLocale;
let t: typeof import("./i18n.ts").t;
let initI18n: typeof import("./i18n.ts").initI18n;

let tempDir = "";

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "jgc-i18n-"));
  fs.mkdirSync(path.join(tempDir, "l10n"));
  fs.writeFileSync(
    path.join(tempDir, "l10n", "bundle.l10n.zh-cn.json"),
    JSON.stringify({
      "Hello {0}": "你好 {0}",
      "Bye {name}": "再见 {name}",
      "Untranslated key": "未翻译的键",
    }),
  );
  ({ hostLocale, t, initI18n } = await import("./i18n.ts"));
});

after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("i18n host helpers", () => {
  it("prefers jgc.locale over VS Code's language", () => {
    locale = "zh-cn";
    language = "en";
    assert.equal(hostLocale(), "zh-cn");
    locale = "";
    assert.equal(hostLocale(), "en");
    language = "fr";
    assert.equal(hostLocale(), "fr");
  });

  it("falls back to vscode.l10n when there is no override", () => {
    locale = "";
    language = "en";
    assert.equal(
      t("Hello {0}", "world"),
      "l10n:Hello {0}".replace("{0}", "world"),
    );
  });

  it("translates with jgc.locale and substitutes positional args", () => {
    const disposable = initI18n(tempDir);
    locale = "zh-cn";
    // initI18n caches the override at activation; re-run to pick up the change.
    disposable.dispose();
    const active = initI18n(tempDir);
    assert.equal(t("Hello {0}", "世界"), "你好 世界");
    assert.equal(t("Hello {0}", "世界", "ignored"), "你好 世界");
    active.dispose();
  });

  it("substitutes named params from an object", () => {
    const disposable = initI18n(tempDir);
    assert.equal(t("Bye {name}", { name: "世界" }), "再见 世界");
    disposable.dispose();
  });

  it("resolves same-language variants to the closest bundle", () => {
    const disposable = initI18n(tempDir);
    locale = "zh-tw";
    const active = initI18n(tempDir);
    assert.equal(t("Untranslated key"), "未翻译的键");
    active.dispose();
    disposable.dispose();
  });

  it("returns the original message when the bundle has no entry", () => {
    const disposable = initI18n(tempDir);
    locale = "zh-cn";
    const active = initI18n(tempDir);
    assert.equal(t("Unknown message"), "l10n:Unknown message");
    active.dispose();
    disposable.dispose();
  });

  it("reloads the override when jgc.locale changes", () => {
    locale = "en";
    const disposable = initI18n(tempDir);
    assert.equal(hostLocale(), "en");
    locale = "zh-cn";
    changeHandler?.({ affectsConfiguration: (key) => key === "jgc.locale" });
    assert.equal(hostLocale(), "zh-cn");
    changeHandler?.({ affectsConfiguration: () => false });
    assert.equal(hostLocale(), "zh-cn");
    disposable.dispose();
  });

  it("survives a missing l10n directory and missing configuration API", () => {
    locale = "zh-cn";
    const disposable = initI18n(path.join(tempDir, "missing"));
    assert.equal(
      t("Hello {0}", "世界"),
      "l10n:Hello {0}".replace("{0}", "世界"),
    );
    disposable.dispose();
    locale = "";
    stub.workspace = {};
    assert.equal(hostLocale(), "en");
    assert.equal(t("Hi"), "l10n:Hi");
  });
});
