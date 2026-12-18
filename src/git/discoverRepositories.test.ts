import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { discoverRepositoryRoots } from "./discoverRepositories.ts";

let root: string;

async function makeRepo(dir: string): Promise<void> {
  await fs.mkdir(path.join(dir, ".git"), { recursive: true });
}

describe("discoverRepositoryRoots", () => {
  before(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-discover-"));
  });

  after(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("returns a workspace folder that is itself a repository", async () => {
    const repo = path.join(root, "single");
    await makeRepo(repo);

    assert.deepEqual(await discoverRepositoryRoots([repo]), [repo]);
  });

  it("finds repositories nested under a plain folder, sorted", async () => {
    const parent = path.join(root, "parent");
    await fs.mkdir(parent, { recursive: true });
    await makeRepo(path.join(parent, "b-repo"));
    await makeRepo(path.join(parent, "a-repo"));

    assert.deepEqual(await discoverRepositoryRoots([parent]), [
      path.join(parent, "a-repo"),
      path.join(parent, "b-repo"),
    ]);
  });

  it("accepts a .git file (worktree/submodule) as a repository", async () => {
    const repo = path.join(root, "linked");
    await fs.mkdir(repo, { recursive: true });
    await fs.writeFile(path.join(repo, ".git"), "gitdir: /elsewhere\n");

    assert.deepEqual(await discoverRepositoryRoots([repo]), [repo]);
  });

  it("skips node_modules and other ignored directories", async () => {
    const parent = path.join(root, "with-noise");
    await fs.mkdir(path.join(parent, "node_modules", "pkg"), {
      recursive: true,
    });
    await makeRepo(path.join(parent, "node_modules", "pkg"));
    await makeRepo(path.join(parent, "real"));

    assert.deepEqual(await discoverRepositoryRoots([parent]), [
      path.join(parent, "real"),
    ]);
  });

  it("does not descend into a repository it already found", async () => {
    const repo = path.join(root, "outer");
    await makeRepo(repo);
    await makeRepo(path.join(repo, "nested"));

    assert.deepEqual(await discoverRepositoryRoots([repo]), [repo]);
  });

  it("ignores missing folders", async () => {
    assert.deepEqual(
      await discoverRepositoryRoots([path.join(root, "does-not-exist")]),
      [],
    );
  });
});
