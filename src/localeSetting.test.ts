import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

// `jgc.locale` is the only place where a language has to be listed by hand.
// `pnpm run generate:nls` keeps that list in step with the dictionaries, and
// these tests fail the build when someone adds a dictionary without running it.
const root = process.cwd();
const l10nDir = path.join(root, "webview", "src", "l10n");

function locales(): string[] {
  return readdirSync(l10nDir)
    .map((file) => file.match(/^([^.]+)\.json$/)?.[1])
    .filter((locale): locale is string => Boolean(locale))
    .sort((a, b) => (a === "en" ? -1 : b === "en" ? 1 : a.localeCompare(b)));
}

describe("jgc.locale setting", () => {
  it("lists every dictionary in the enum and its description", () => {
    const pkg = JSON.parse(
      readFileSync(path.join(root, "package.json"), "utf8"),
    );
    const setting = pkg.contributes.configuration.properties["jgc.locale"];
    const expected = locales();
    assert.deepEqual(setting.enum, ["", ...expected]);
    assert.deepEqual(setting.enumDescriptions, [
      "%contrib.config.locale.auto%",
      ...expected.map((locale) => `%contrib.config.locale.name.${locale}%`),
    ]);
  });

  it("names each language in the generated nls bundles", () => {
    const template = JSON.parse(
      readFileSync(path.join(root, "package.nls.json"), "utf8"),
    );
    for (const locale of locales()) {
      const key = `contrib.config.locale.name.${locale}`;
      assert.ok(
        typeof template[key] === "string" && template[key].length > 0,
        `package.nls.json is missing ${key}`,
      );
      if (locale === "en") continue;
      const bundle = JSON.parse(
        readFileSync(path.join(root, `package.nls.${locale}.json`), "utf8"),
      );
      assert.equal(bundle[key], template[key]);
    }
  });

  it("resolves every %contrib.*% placeholder used by package.json", () => {
    const pkg = JSON.parse(
      readFileSync(path.join(root, "package.json"), "utf8"),
    );
    const template = JSON.parse(
      readFileSync(path.join(root, "package.nls.json"), "utf8"),
    );
    const placeholders = new Set<string>();
    const walk = (value: unknown) => {
      if (typeof value === "string") {
        for (const m of value.matchAll(/%([^%]+)%/g)) placeholders.add(m[1]);
      } else if (Array.isArray(value)) {
        for (const item of value) walk(item);
      } else if (value && typeof value === "object") {
        for (const item of Object.values(value)) walk(item);
      }
    };
    walk(pkg);
    const missing = [...placeholders].filter((key) => !(key in template));
    assert.deepEqual(missing, []);
  });
});
