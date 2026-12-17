import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

// Tests are a large share of the repository now, and nothing is more invisible
// than a test file that quietly travels inside the VSIX. These checks fail the
// build instead of the Marketplace listing.
const root = process.cwd();

function ignoreRules(): string[] {
  return readFileSync(path.join(root, ".vscodeignore"), "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

/** Every directory that is excluded wholesale, e.g. `src/**` -> `src`. */
function excludedRoots(rules: string[]): string[] {
  return rules
    .filter((rule) => rule.endsWith("/**"))
    .map((rule) => rule.slice(0, -3));
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".git") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full, out);
    } else {
      out.push(path.relative(root, full));
    }
  }
  return out;
}

describe("packaging", () => {
  it("keeps the source trees out of the package", () => {
    const rules = ignoreRules();
    for (const required of ["src/**", "webview/**", "node_modules/**"]) {
      assert.ok(
        rules.includes(required),
        `${required} must stay in .vscodeignore`,
      );
    }
  });

  it("keeps every TypeScript source and test out of the package", () => {
    const rules = ignoreRules();
    // `**/*.ts` covers both the extension and the webview tests; src/** and
    // webview/** cover the fixtures that are not .ts (JSON dictionaries, CSS…).
    assert.ok(rules.includes("**/*.ts"), "**/*.ts must stay in .vscodeignore");
    assert.ok(
      rules.includes("**/*.tsx"),
      "**/*.tsx must stay in .vscodeignore",
    );
  });

  it("does not re-include anything it just excluded", () => {
    const negations = ignoreRules().filter((rule) => rule.startsWith("!"));
    assert.deepEqual(
      negations,
      [],
      `negations in .vscodeignore can resurrect excluded files: ${negations.join(", ")}`,
    );
  });

  it("keeps every test file inside an excluded tree", () => {
    const excluded = excludedRoots(ignoreRules());
    const tests = walk(root).filter((file) => /\.test\.tsx?$/.test(file));
    assert.ok(
      tests.length > 100,
      `expected the test suite, saw ${tests.length}`,
    );
    const strays = tests.filter(
      (file) => !excluded.some((dir) => file.startsWith(`${dir}${path.sep}`)),
    );
    assert.deepEqual(
      strays,
      [],
      `test files outside src/ and webview/ would ship: ${strays.join(", ")}`,
    );
  });

  it("keeps test-only dependencies out of the compiled bundles", () => {
    const markers = ["vitest", "@testing-library", "node:test", "vscodeStub"];
    for (const bundle of ["dist/extension.js", "dist/webview/assets/main.js"]) {
      const full = path.join(root, bundle);
      if (!existsSync(full)) continue;
      const code = readFileSync(full, "utf8");
      const found = markers.filter((marker) => code.includes(marker));
      // `node:test` may appear in a comment-free way only if a test leaked in.
      assert.deepEqual(found, [], `${bundle} contains ${found.join(", ")}`);
    }
  });
});
