import { describe, expect, it } from "vitest";
import { allDictionaries } from "./bundle";
import { getLocale, setLocale, t, tpl } from "./t";

describe("i18n dictionary loading", () => {
  it("loads all locale dictionaries as plain objects (not { default })", () => {
    const dicts = allDictionaries();
    const locales = Object.keys(dicts);
    expect(locales).toContain("en");
    expect(locales).toContain("zh-cn");
    // A plain dict must resolve known keys directly (fails if wrapped in {default})
    const en = dicts.en;
    expect(en["worktree.colBranch"]).toBe("Branch");
    expect(en["panel.searchPlaceholder"]).toBe("Text or hash");
    const zh = dicts["zh-cn"] as Record<string, string>;
    expect(zh["worktree.colBranch"]).toBe("分支");
  });
});

describe("t() / tpl()", () => {
  it("returns English by default", () => {
    setLocale("en");
    expect(getLocale()).toBe("en");
    expect(t("worktree.colBranch")).toBe("Branch");
  });

  it("switches to zh-cn and interpolates params", () => {
    setLocale("zh-cn");
    expect(getLocale()).toBe("zh-cn");
    expect(t("worktree.colBranch")).toBe("分支");
    // interpolation
    expect(t("worktree.branchExists", { branch: "main" })).toBe(
      "分支 'main' 已存在",
    );
  });

  it("falls back to English for missing locale and prints key only when unknown", () => {
    setLocale("xx");
    expect(getLocale()).toBe("en");
    setLocale("en");
    expect(t("definitely.not.a.key")).toBe("definitely.not.a.key");
  });

  it("resolves a regional variant to the same-language dictionary", () => {
    // vscode.env.language is "zh-tw" / "pt-br" style; without this, a
    // Traditional Chinese user would silently get English.
    expect(setLocale("zh-tw")).toBe("zh-cn");
    expect(t("worktree.colBranch")).toBe("分支");
    setLocale("en");
  });

  it("plural via _one/_other", () => {
    expect(tpl("worktree.deleteConfirmMany", 1)).toBe("Delete 1 worktree?");
    expect(tpl("worktree.deleteConfirmMany", 3)).toBe("Delete 3 worktrees?");
  });

  it("includes the count in the shelf file plural", () => {
    expect(tpl("shelf.files", 1)).toBe("1 file");
    expect(tpl("shelf.files", 2)).toBe("2 files");
    setLocale("zh-cn");
    expect(tpl("shelf.files", 2)).toBe("2 个文件");
    setLocale("en");
  });
});

describe("dictionary parity", () => {
  const dicts = allDictionaries();
  const locales = Object.keys(dicts).sort();

  it("has the same keys in every locale", () => {
    const en = Object.keys(dicts.en).sort();
    for (const locale of locales) {
      const keys = Object.keys(dicts[locale]).sort();
      const missing = en.filter((k) => !keys.includes(k));
      const extra = keys.filter((k) => !en.includes(k));
      expect({ locale, missing, extra }).toEqual({
        locale,
        missing: [],
        extra: [],
      });
    }
  });

  it("keeps the same {placeholders} in every translation", () => {
    const placeholders = (value: string) =>
      [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const locale of locales) {
      for (const [key, enValue] of Object.entries(dicts.en)) {
        const translated = dicts[locale][key];
        expect({ locale, key, ph: placeholders(translated) }).toEqual({
          locale,
          key,
          ph: placeholders(enValue),
        });
      }
    }
  });
});
