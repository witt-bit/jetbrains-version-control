import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

installVscodeStub({});

let ideaPatch: typeof import("./ideaPatch.ts");
before(async () => {
  ideaPatch = await import("./ideaPatch.ts");
});

/** Builds an IDEA shelf patch for one file. */
function patch(options: {
  base?: string;
  diff?: string[];
  charset?: boolean;
  path?: string;
}): string {
  const lines = [
    `Index: ${options.path ?? "src/a.ts"}`,
    "IDEA created",
    "====",
  ];
  if (options.charset !== false) {
    lines.push("com.intellij.openapi.diff.impl.patch.CharsetEP", "<+>UTF-8");
  }
  lines.push(
    "com.intellij.openapi.diff.impl.patch.BaseRevisionTextPatchEP",
    `<+>${options.base ?? "a\\nb\\nc"}`,
  );
  lines.push(...(options.diff ?? ["--- a/src/a.ts", "+++ b/src/a.ts"]));
  return lines.join("\n");
}

describe("applyUnifiedDiff", () => {
  it("returns the base content when there are no hunks", () => {
    assert.equal(ideaPatch.applyUnifiedDiff("a\nb", []), "a\nb");
  });

  it("replaces a line inside a hunk", () => {
    const result = ideaPatch.applyUnifiedDiff("a\nb\nc", [
      "--- a",
      "+++ b",
      "@@ -2,1 +2,1 @@",
      "-b",
      "+B",
    ]);
    assert.equal(result, "a\nB\nc");
  });

  it("inserts added lines and keeps context lines", () => {
    const result = ideaPatch.applyUnifiedDiff("a\nc", [
      "@@ -1,2 +1,3 @@",
      " a",
      "+b",
      " c",
    ]);
    assert.equal(result, "a\nb\nc");
  });

  it("deletes lines", () => {
    const result = ideaPatch.applyUnifiedDiff("a\nb\nc", [
      "@@ -1,3 +1,2 @@",
      " a",
      "-b",
      " c",
    ]);
    assert.equal(result, "a\nc");
  });

  it("applies several hunks in order", () => {
    const base = "1\n2\n3\n4\n5\n6";
    const result = ideaPatch.applyUnifiedDiff(base, [
      "@@ -1,2 +1,2 @@",
      "-1",
      "+one",
      " 2",
      "@@ -5,2 +5,2 @@",
      "-5",
      "+five",
      " 6",
    ]);
    assert.equal(result, "one\n2\n3\n4\nfive\n6");
  });

  it("ignores the no-newline marker", () => {
    const result = ideaPatch.applyUnifiedDiff("a", [
      "@@ -1,1 +1,1 @@",
      "-a",
      "+b",
      "\\ No newline at end of file",
    ]);
    assert.equal(result, "b");
  });
});

describe("parseIdeaPatchForFile", () => {
  it("extracts the base text and the diff for the requested file", () => {
    const result = ideaPatch.parseIdeaPatchForFile(
      patch({
        diff: [
          "--- a/src/a.ts",
          "+++ b/src/a.ts",
          "@@ -1,3 +1,3 @@",
          " a",
          "-b",
          "+B",
          " c",
        ],
      }),
      "src/a.ts",
    );
    assert.equal(result.baseContent, "a\nb\nc");
    assert.equal(result.modifiedContent, "a\nB\nc");
  });

  it("unescapes the base text in one pass", () => {
    const result = ideaPatch.parseIdeaPatchForFile(
      patch({ base: "x\\\\ny\\tz\\r\\\\" }),
      "src/a.ts",
    );
    assert.equal(result.baseContent, "x\\ny\tz\r\\");
  });

  it("keeps an unknown escape as it was", () => {
    const result = ideaPatch.parseIdeaPatchForFile(
      patch({ base: "q\\w" }),
      "src/a.ts",
    );
    assert.equal(result.baseContent, "q\\w");
  });

  it("skips the charset line", () => {
    const result = ideaPatch.parseIdeaPatchForFile(patch({}), "src/a.ts");
    assert.equal(result.baseContent, "a\nb\nc");
  });

  it("returns the base text when the file has no hunks", () => {
    const result = ideaPatch.parseIdeaPatchForFile(patch({}), "src/a.ts");
    assert.equal(result.modifiedContent, "a\nb\nc");
  });

  it("stops at the next file's section", () => {
    const content = [
      patch({ path: "src/a.ts", base: "a" }),
      patch({ path: "src/b.ts", base: "b" }),
    ].join("\n");
    const result = ideaPatch.parseIdeaPatchForFile(content, "src/b.ts");
    assert.equal(result.baseContent, "b");
  });

  it("returns empty content for a file that is not in the patch", () => {
    const result = ideaPatch.parseIdeaPatchForFile(patch({}), "src/missing.ts");
    assert.equal(result.baseContent, "");
    assert.equal(result.modifiedContent, "");
  });
});
