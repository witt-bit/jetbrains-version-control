import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseWorktreeConflict } from "./worktreeConflict.ts";

// git 报的路径就是用户要找的 worktree 路径，必须原样取出来。
// 现代 git (2.36+) 与老版本的措辞不同，两种都要认。

describe("parseWorktreeConflict", () => {
  it("reads the path from the modern message", () => {
    assert.equal(
      parseWorktreeConflict(
        "fatal: 'feat' is already used by worktree at '/private/tmp/wttest2'",
      ),
      "/private/tmp/wttest2",
    );
  });

  it("reads the path from the older message", () => {
    assert.equal(
      parseWorktreeConflict(
        "fatal: 'feat' is already checked out at '/Users/me/wt'",
      ),
      "/Users/me/wt",
    );
  });

  it("returns null for unrelated errors", () => {
    assert.equal(
      parseWorktreeConflict(
        "error: Your local changes to the following files would be overwritten",
      ),
      null,
    );
  });
});
