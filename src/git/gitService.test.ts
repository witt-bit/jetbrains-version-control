import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { promisify } from "node:util";
import { GitService } from "./gitService.ts";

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

describe("GitService against a real repository", () => {
  let repo: string;
  let service: GitService;

  const run = (args: string[], env?: Record<string, string | undefined>) =>
    git(repo, args, env);

  before(async () => {
    repo = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-service-"));
    await run(["init", "-q", "-b", "main"]);
    await run(["config", "user.email", "test@example.com"]);
    await run(["config", "user.name", "Test"]);
    await fs.writeFile(path.join(repo, "a.txt"), "one\n");
    await run(["add", "."]);
    await run(["commit", "-qm", "first"]);
    await fs.writeFile(path.join(repo, "b.txt"), "two\n");
    await run(["add", "."]);
    await run(["commit", "-qm", "second"]);
    service = new GitService(repo);
  });

  after(async () => {
    await fs.rm(repo, { recursive: true, force: true });
  });

  beforeEach(() => {
    service.invalidateCache();
  });

  it("reports the repository root", () => {
    assert.equal(service.root, repo);
  });

  it("detects that git is available in the repository", async () => {
    assert.equal(await service.checkGitAvailable(), true);
  });

  it("reads the log newest first with subject and parents", async () => {
    const commits = await service.getLog();
    assert.deepEqual(
      commits.map((c) => c.subject),
      ["second", "first"],
    );
    assert.equal(commits[0].parents.length, 1);
    assert.equal(commits[1].parents.length, 0);
  });

  it("respects maxCount", async () => {
    const commits = await service.getLog({ maxCount: 1 });
    assert.equal(commits.length, 1);
    assert.equal(commits[0].subject, "second");
  });

  it("caches the log until the cache is invalidated", async () => {
    const first = await service.getLog();
    await fs.writeFile(path.join(repo, "c.txt"), "three\n");
    await run(["add", "."]);
    await run(["commit", "-qm", "third"]);

    assert.equal((await service.getLog()).length, first.length);

    service.invalidateCache("log:");
    assert.equal((await service.getLog()).length, first.length + 1);
  });

  it("filters the log by a literal search term", async () => {
    const commits = await service.getLog({ search: "first" });
    assert.deepEqual(
      commits.map((c) => c.subject),
      ["first"],
    );
  });

  it("finds a commit by an abbreviated hash even outside the page", async () => {
    const all = await service.getLog();
    const oldest = all[all.length - 1];
    const commits = await service.getLog({ search: oldest.hash.slice(0, 7) });
    assert.equal(commits.length, 1);
    assert.equal(commits[0].hash, oldest.hash);
  });

  it("treats a regex metacharacter in the search as literal", async () => {
    await fs.writeFile(path.join(repo, "d.txt"), "four\n");
    await run(["add", "."]);
    await run(["commit", "-qm", "fix [parser] crash"]);
    service.invalidateCache();

    const commits = await service.getLog({ search: "fix [parser]" });
    assert.deepEqual(
      commits.map((c) => c.subject),
      ["fix [parser] crash"],
    );
  });

  it("lists the current branch and its head", async () => {
    const branches = await service.getBranches();
    const main = branches.find((b) => b.name === "main");
    assert.ok(main);
    assert.equal(main.isCurrent, true);
    assert.equal(main.isRemote, false);
  });

  it("reports the current branch name", async () => {
    assert.equal(await service.getCurrentBranch(), "main");
  });

  it("creates and deletes a branch", async () => {
    await service.createBranch("feature", "main");
    service.invalidateCache();
    assert.ok((await service.getBranches()).some((b) => b.name === "feature"));

    await service.deleteBranch("feature");
    service.invalidateCache();
    assert.ok(!(await service.getBranches()).some((b) => b.name === "feature"));
  });

  it("creates a tag and lists it", async () => {
    const first = (await service.getLog()).at(-1);
    await service.createTag("v1", first?.hash ?? "");
    service.invalidateCache();
    assert.ok((await service.getTags()).some((t) => t.name === "v1"));
  });

  it("reads a file's content at a revision", async () => {
    const commits = await service.getLog();
    const first = commits[commits.length - 1];
    assert.equal(await service.getFileContent(first.hash, "a.txt"), "one\n");
  });

  it("returns the staged and unstaged working tree changes", async () => {
    await fs.writeFile(path.join(repo, "a.txt"), "changed\n");
    await fs.writeFile(path.join(repo, "new.txt"), "new\n");

    const changes = await service.getWorkingTreeChanges();
    const byPath = new Map(changes.map((c) => [c.path, c]));
    assert.equal(byPath.get("a.txt")?.status, "modified");
    assert.equal(byPath.get("new.txt")?.status, "untracked");
  });

  it("stages a file and reports it as staged", async () => {
    await fs.writeFile(path.join(repo, "a.txt"), "staged\n");
    await service.stageFile("a.txt");

    const changes = await service.getWorkingTreeChanges();
    assert.ok(
      changes.some(
        (c) => c.path === "a.txt" && c.staged && c.status === "modified",
      ),
    );
    await run(["reset", "-q", "HEAD"]);
    await run(["checkout", "--", "a.txt"]);
  });

  it("commits the staged changes and clears them from the status", async () => {
    await fs.writeFile(path.join(repo, "a.txt"), "committed\n");
    await service.stageFile("a.txt");
    await service.commit("commit from test");

    assert.equal((await service.getLog()).at(0)?.subject, "commit from test");
    const changes = await service.getWorkingTreeChanges();
    assert.ok(!changes.some((c) => c.path === "a.txt"));
  });

  it("rolls a modified file back to HEAD", async () => {
    const head = await fs.readFile(path.join(repo, "a.txt"), "utf-8");
    await fs.writeFile(path.join(repo, "a.txt"), "to be discarded\n");
    await service.rollbackFile("a.txt");
    assert.equal(await fs.readFile(path.join(repo, "a.txt"), "utf-8"), head);
  });

  it("returns the last commit message", async () => {
    assert.equal(await service.getLastCommitMessage(), "commit from test");
  });

  it("returns the configured user", async () => {
    const user = await service.getCurrentUser();
    assert.equal(user?.name, "Test");
    assert.equal(user?.email, "test@example.com");
  });

  it("reports the repository as not ignored for a tracked file", async () => {
    assert.equal(await service.isIgnored("a.txt"), false);
  });

  it("lists a worktree entry for the repository itself", async () => {
    const worktrees = await service.listWorktrees();
    assert.equal(worktrees.length, 1);
    // git resolves the path through symlinks (macOS /var -> /private/var).
    assert.equal(worktrees[0].path, await fs.realpath(repo));
  });

  it("answers ancestry questions against HEAD", async () => {
    const commits = await service.getLog();
    assert.equal(await service.isAncestorOfHead(commits[0].hash), true);
  });

  it("returns the parents of a commit", async () => {
    const commits = await service.getLog();
    const head = commits[0];
    const parents = await service.getCommitParents(head.hash);
    assert.equal(parents.length, 1);
  });
});

describe("GitService.switchRepository", () => {
  let first: string;
  let second: string;

  before(async () => {
    first = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-switch-a-"));
    second = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-switch-b-"));
    for (const [dir, branch] of [
      [first, "main"],
      [second, "other"],
    ] as const) {
      await git(dir, ["init", "-q", "-b", branch]);
      await git(dir, ["config", "user.email", "test@example.com"]);
      await git(dir, ["config", "user.name", "Test"]);
      await fs.writeFile(path.join(dir, "a.txt"), "one\n");
      await git(dir, ["add", "."]);
      await git(dir, ["commit", "-qm", "first"]);
    }
  });

  after(async () => {
    await fs.rm(first, { recursive: true, force: true });
    await fs.rm(second, { recursive: true, force: true });
  });

  it("points every git command at the new repository", async () => {
    const service = new GitService(first);
    assert.equal(await service.getCurrentBranch(), "main");

    service.switchRepository(second);
    assert.equal(service.root, second);
    assert.equal(await service.getCurrentBranch(), "other");
    assert.equal((await service.getLog())[0].subject, "first");
  });

  it("drops the cached data of the previous repository", async () => {
    const service = new GitService(first);
    await service.getBranches();
    service.switchRepository(second);
    const branches = await service.getBranches();
    assert.deepEqual(
      branches.map((b) => b.name),
      ["other"],
    );
  });

  it("is a no-op for the same root", () => {
    const service = new GitService(first);
    service.switchRepository(first);
    assert.equal(service.root, first);
  });
});
