import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { promisify } from "node:util";
import { shelveSelectedPaths } from "./shelve.ts";

const execFileAsync = promisify(execFile);

async function git(
  cwd: string,
  args: string[],
  env?: Record<string, string | undefined>,
): Promise<string> {
  const { stdout } = await execFileAsync(
    "git",
    ["-c", "core.quotepath=false", ...args],
    { cwd, env: { ...process.env, LC_ALL: "C", ...env } },
  );
  return stdout;
}

async function status(cwd: string): Promise<string[]> {
  const out = await git(cwd, ["status", "--porcelain=v1"]);
  return out
    .split("\n")
    .filter((l) => l.length > 0)
    .sort();
}

describe("shelveSelectedPaths", () => {
  let repo: string;
  const run = (args: string[], env?: Record<string, string | undefined>) =>
    git(repo, args, env);

  before(async () => {
    repo = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-shelve-"));
    await run(["init", "-q"]);
    await run(["config", "user.email", "test@example.com"]);
    await run(["config", "user.name", "Test"]);
    for (const name of ["f.txt", "g.txt", "h.txt", "f [1].txt"]) {
      await fs.writeFile(path.join(repo, name), `${name}\n`);
    }
    await run(["add", "."]);
    await run(["commit", "-qm", "init"]);
  });

  after(async () => {
    await fs.rm(repo, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await run(["stash", "clear"]).catch(() => "");
    await run(["reset", "-q", "HEAD"]);
    await run(["checkout", "--", "."]);
    for (const entry of await fs.readdir(repo)) {
      if (!["f.txt", "g.txt", "h.txt", "f [1].txt", ".git"].includes(entry)) {
        await fs.rm(path.join(repo, entry), { recursive: true, force: true });
      }
    }
  });

  it("shelves only the selected paths and keeps the rest staged", async () => {
    await fs.writeFile(path.join(repo, "f.txt"), "f changed\n");
    await fs.writeFile(path.join(repo, "g.txt"), "g changed\n");
    await fs.writeFile(path.join(repo, "h.txt"), "h changed\n");
    await fs.writeFile(path.join(repo, "f [1].txt"), "bracket changed\n");
    await run(["add", "f.txt", "g.txt"]);

    await shelveSelectedPaths(run, "selected", ["f.txt", "f [1].txt"]);

    // The shelved files are back at HEAD; g.txt stays staged, h.txt stays
    // modified and unstaged.
    assert.deepEqual(await status(repo), [" M h.txt", "M  g.txt"]);
    assert.equal(
      await fs.readFile(path.join(repo, "f.txt"), "utf-8"),
      "f.txt\n",
    );
    assert.equal(
      await fs.readFile(path.join(repo, "f [1].txt"), "utf-8"),
      "f [1].txt\n",
    );

    const stashed = (await run(["stash", "show", "--name-only", "stash@{0}"]))
      .split("\n")
      .filter((l) => l.length > 0)
      .sort();
    assert.deepEqual(stashed, ["f [1].txt", "f.txt"]);
  });

  it("shelves both the staged and unstaged changes of a selected file", async () => {
    await fs.writeFile(path.join(repo, "f.txt"), "staged\n");
    await run(["add", "f.txt"]);
    await fs.writeFile(path.join(repo, "f.txt"), "unstaged\n");

    await shelveSelectedPaths(run, "partial", ["f.txt"]);

    // The whole file change travels with the shelf and the file goes back to
    // HEAD, exactly like shelving the file in the IDE does.
    assert.deepEqual(await status(repo), []);
    assert.equal(
      await fs.readFile(path.join(repo, "f.txt"), "utf-8"),
      "f.txt\n",
    );
  });

  it("treats bracket characters as literal path characters", async () => {
    await fs.writeFile(path.join(repo, "f [1].txt"), "bracket changed\n");
    await fs.writeFile(path.join(repo, "f 1.txt"), "decoy\n");
    await run(["add", "f [1].txt", "f 1.txt"]);

    await shelveSelectedPaths(run, "bracket", ["f [1].txt"]);

    const stashed = (await run(["stash", "show", "--name-only", "stash@{0}"]))
      .split("\n")
      .filter((l) => l.length > 0)
      .sort();
    assert.deepEqual(stashed, ["f [1].txt"]);
    assert.equal(
      await fs.readFile(path.join(repo, "f 1.txt"), "utf-8"),
      "decoy\n",
    );
  });
});
