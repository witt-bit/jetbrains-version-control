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

describe("GitService operations against a real repository", () => {
  let repo: string;
  let origin: string;
  let service: GitService;
  let base: string;

  const run = (args: string[], env?: Record<string, string | undefined>) =>
    git(repo, args, env);

  const write = async (name: string, content: string) => {
    const full = path.join(repo, name);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content);
  };

  const read = (name: string) => fs.readFile(path.join(repo, name), "utf8");

  before(async () => {
    repo = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-ops-"));
    origin = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-origin-"));
    await git(origin, ["init", "-q", "--bare", "-b", "main"]);
    await run(["init", "-q", "-b", "main"]);
    await run(["config", "user.email", "test@example.com"]);
    await run(["config", "user.name", "Test"]);
    await run(["config", "commit.gpgsign", "false"]);
    await run(["config", "advice.detachedHead", "false"]);
    await run(["remote", "add", "origin", origin]);
    await write("a.txt", "one\ntwo\nthree\n");
    await run(["add", "."]);
    await run(["commit", "-qm", "first"]);
    await write("b.txt", "bee\n");
    await run(["add", "."]);
    await run(["commit", "-qm", "second"]);
    base = (await run(["rev-parse", "HEAD"])).trim();
    service = new GitService(repo);
  });

  after(async () => {
    await fs.rm(repo, { recursive: true, force: true });
    await fs.rm(origin, { recursive: true, force: true });
  });

  // Every test starts from the same commit, a clean tree and the main branch.
  beforeEach(async () => {
    await run(["checkout", "-q", "-f", "main"]);
    await run(["reset", "-q", "--hard", base]);
    await run(["clean", "-q", "-fd"]);
    service.invalidateCache();
  });

  // ---------------------------------------------------------------- branches

  it("lists branches and marks the current one", async () => {
    const branches = await service.getBranches();
    const main = branches.find((b) => b.name === "main");
    assert.equal(main?.isCurrent, true);
    assert.ok(branches.every((b) => !b.isRemote));
  });

  it("creates, checks out, renames and deletes a branch", async () => {
    await service.createBranch("feature/x", base);
    assert.equal(await service.branchExists("feature/x"), true);
    assert.equal(await service.getCurrentBranch(), "main");

    await service.checkout("feature/x");
    assert.equal(await service.getCurrentBranch(), "feature/x");

    await service.renameBranch("feature/x", "feature/y");
    assert.equal(await service.branchExists("feature/x"), false);
    assert.equal(await service.getCurrentBranch(), "feature/y");

    await service.checkout("main");
    await service.deleteBranch("feature/y");
    assert.equal(await service.branchExists("feature/y"), false);
  });

  it("refuses to delete a branch that is not merged", async () => {
    await service.createBranch("feature/unmerged", base);
    await service.checkout("feature/unmerged");
    await write("unmerged.txt", "x\n");
    await run(["add", "."]);
    await run(["commit", "-qm", "unmerged work"]);
    await service.checkout("main");

    await assert.rejects(() => service.deleteBranch("feature/unmerged"));
    await service.deleteBranch("feature/unmerged", true);
    assert.equal(await service.branchExists("feature/unmerged"), false);
  });

  it("creates a branch from an older commit", async () => {
    const first = (await run(["rev-list", "--max-parents=0", base])).trim();
    await service.createBranchFromCommit("from-first", first);
    assert.equal(await service.branchExists("from-first"), true);
    await service.deleteBranch("from-first");
  });

  it("reports the parents of a commit", async () => {
    const parents = await service.getCommitParents(base);
    assert.equal(parents.length, 1);
    const first = (await run(["rev-list", "--max-parents=0", base])).trim();
    assert.deepEqual(await service.getCommitParents(first), []);
  });

  it("knows whether a commit is an ancestor of HEAD", async () => {
    const first = (await run(["rev-list", "--max-parents=0", base])).trim();
    assert.equal(await service.isAncestorOfHead(first), true);
    // An unknown object makes git exit with 128, which is not "not an ancestor".
    await assert.rejects(() => service.isAncestorOfHead("0".repeat(40)));
  });

  it("checks out a branch with local changes through the smart path", async () => {
    await service.createBranch("smart-target", base);
    await write("a.txt", "one\nCHANGED\nthree\n");
    await service.smartCheckout("smart-target");
    assert.equal(await service.getCurrentBranch(), "smart-target");
    assert.match(await read("a.txt"), /CHANGED/);
  });

  it("force-checks out and drops the local changes", async () => {
    await write("a.txt", "one\nDISCARD ME\nthree\n");
    await service.forceCheckout("main");
    assert.doesNotMatch(await read("a.txt"), /DISCARD ME/);
  });

  // ---------------------------------------------------------------- tags

  it("creates, lists, diffs and deletes a tag", async () => {
    await service.createTag("v1", base);
    assert.ok((await service.getTags()).some((t) => t.name === "v1"));

    await service.createTag("v2", base, "annotated tag");
    const annotated = (await service.getTags()).find((t) => t.name === "v2");
    assert.equal(annotated?.message, "annotated tag");

    assert.equal(typeof (await service.showTagDiff("v2")), "string");

    await service.deleteTag("v1");
    await service.deleteTag("v2");
    assert.equal(
      (await service.getTags()).some((t) => t.name === "v1"),
      false,
    );
  });

  it("checks out a tag into a detached HEAD and reports no branch", async () => {
    await service.createTag("vct", base);
    await service.checkoutTag("vct");
    assert.equal(await service.getCurrentBranch(), null);
    await service.checkout("main");
    await service.deleteTag("vct");
  });

  // ---------------------------------------------------------------- remotes

  it("adds, re-addresses, renames and removes a remote", async () => {
    await service.addRemote("backup", origin);
    let urls = await service.getRemoteUrls();
    assert.equal(urls.find((r) => r.name === "backup")?.url, origin);

    await service.setRemoteUrl("backup", `${origin}/`);
    urls = await service.getRemoteUrls();
    assert.equal(urls.find((r) => r.name === "backup")?.url, `${origin}/`);

    await service.renameRemote("backup", "backup2");
    urls = await service.getRemoteUrls();
    assert.equal(
      urls.some((r) => r.name === "backup2"),
      true,
    );

    await service.removeRemote("backup2");
    urls = await service.getRemoteUrls();
    assert.equal(
      urls.some((r) => r.name === "backup2"),
      false,
    );
  });

  it("falls back to origin as the default remote", async () => {
    assert.equal(await service.getDefaultRemote(), "origin");
  });

  it("pushes, fetches and reports the ahead commits", async () => {
    await service.push("main", false, "origin");
    await service.fetch("origin");
    assert.deepEqual(await service.getAheadCommits("main", "origin"), []);
  });

  it("pushes and deletes a remote branch", async () => {
    await service.createBranch("remote-one", base);
    await service.push("remote-one", false, "origin");
    await service.fetch("origin");
    const remotes = await service.getRemoteBranches();
    assert.ok(remotes.some((r) => r.branches.includes("remote-one")));
    await service.deleteRemoteBranch("origin/remote-one");
    await service.deleteBranch("remote-one");
  });

  // ---------------------------------------------------------------- status

  it("reports the working tree state and stages it", async () => {
    await write("a.txt", "one\nSTAGED\nthree\n");
    await service.stageFile("a.txt");
    await write("b.txt", "bee\nunstaged\n");
    await write("new.txt", "fresh\n");

    const working = await service.getWorkingTreeChanges();
    assert.ok(working.some((f) => f.path === "a.txt" && f.staged));
    assert.ok(
      working.some((f) => f.path === "new.txt" && f.status === "untracked"),
    );

    await service.unstageFile("a.txt");
    const unstaged = await service.getWorkingTreeChanges();
    assert.equal(unstaged.find((f) => f.path === "a.txt")?.staged, false);

    await service.stageAll();
    const stagedAll = await service.getWorkingTreeChanges();
    assert.ok(stagedAll.every((f) => f.staged));

    await service.unstageAll();
    const cleared = await service.getWorkingTreeChanges();
    assert.ok(cleared.every((f) => !f.staged));
  });

  it("reports ignored files", async () => {
    await write(".gitignore", "ignored.txt\n");
    await write("ignored.txt", "x\n");
    assert.equal(await service.isIgnored("ignored.txt"), true);
    assert.equal(await service.isIgnored("a.txt"), false);
  });

  // ---------------------------------------------------------------- diffs

  it("reads a file at a revision and compares it with the working tree", async () => {
    assert.equal(
      await service.getFileContent(base, "a.txt"),
      "one\ntwo\nthree\n",
    );
    const buffer = await service.getFileContentBuffer(base, "a.txt");
    assert.equal(buffer.toString("utf8"), "one\ntwo\nthree\n");

    await write("a.txt", "one\nTWO\nthree\n");
    assert.match(await service.getDiffWithLocal(base), /TWO/);
  });

  it("lists the files of a commit and of a range", async () => {
    assert.deepEqual(
      (await service.getCommitFiles(base)).map((f) => f.newPath).sort(),
      ["b.txt"],
    );
    const first = (await run(["rev-list", "--max-parents=0", base])).trim();
    const range = await service.getCommitRangeFiles([first, base]);
    assert.ok(range.length >= 2);
  });

  it("lists the repository tree at a revision", async () => {
    const first = (await run(["rev-list", "--max-parents=0", base])).trim();
    const tree = await service.getRepoTreeAtRevision(first);
    assert.ok(tree.includes("a.txt"));
    assert.equal(tree.includes("b.txt"), false);
  });

  it("produces the patch of exactly that commit", async () => {
    const patch = await service.getPatchForCommit(base);
    assert.match(patch, /b\.txt/);
    assert.doesNotMatch(patch, /a\.txt/);
    const label = await service.getCommitLabel(base);
    assert.equal(label.subject, "second");
    assert.match(label.short, /^[0-9a-f]{7,}$/);
  });

  it("collapses the file range of a commit", async () => {
    const first = (await run(["rev-list", "--max-parents=0", base])).trim();
    const range = await service.findFileRange([base, first], "b.txt");
    assert.deepEqual(range, { newest: base, oldest: base });
  });

  it("diffs the working tree against a ref", async () => {
    await write("c.txt", "extra\n");
    const changes = await service.getChangesAgainstRef("HEAD");
    assert.ok(changes.some((f) => f.path === "c.txt"));
  });

  // ---------------------------------------------------------------- history

  it("resets to an older commit in every mode", async () => {
    const parent = (await run(["rev-parse", "HEAD~1"])).trim();
    for (const mode of ["soft", "mixed", "hard", "keep"] as const) {
      await service.resetToCommit(parent, mode);
      assert.equal((await run(["rev-parse", "HEAD"])).trim(), parent);
      await service.resetToCommit(base, "hard");
    }
  });

  it("cherry-picks a commit onto another branch", async () => {
    await service.createBranch("pick-target", base);
    await service.checkout("pick-target");
    await run(["reset", "-q", "--hard", "HEAD~1"]);
    await service.cherryPick(base);
    assert.equal(await service.getCurrentBranch(), "pick-target");
    assert.equal(await service.getLastCommitMessage(), "second");
  });

  it("reverts a commit", async () => {
    await service.revertCommit(base);
    assert.match(await service.getLastCommitMessage(), /Revert/);
  });

  it("restores a file from a commit and from its parent", async () => {
    await write("a.txt", "one\nLOCAL\nthree\n");
    await service.checkoutFileFromCommit(base, "a.txt");
    assert.equal(await read("a.txt"), "one\ntwo\nthree\n");

    await write("a.txt", "one\nEDITED\nthree\n");
    await run(["add", "."]);
    await run(["commit", "-qm", "edit a"]);
    const edited = (await run(["rev-parse", "HEAD"])).trim();
    await write("a.txt", "one\nWORKING\nthree\n");
    await service.checkoutFileFromParent(edited, "a.txt");
    assert.equal(await read("a.txt"), "one\ntwo\nthree\n");
  });

  it("checks out an older commit into a detached HEAD", async () => {
    const first = (await run(["rev-list", "--max-parents=0", base])).trim();
    await service.checkoutCommit(first);
    assert.equal(await service.getCurrentBranch(), null);
  });

  it("reads the head commit and the recent messages", async () => {
    assert.equal(await service.headCommit(), base);
    const recent = await service.getRecentCommitMessages(5);
    assert.ok(recent.length >= 1);
    assert.equal(await service.getLastCommitMessage(), "second");
  });

  // ---------------------------------------------------------------- states

  it("reports an idle merge, rebase and cherry-pick", async () => {
    assert.equal((await service.getMergeState()).isMerging, false);
    assert.equal((await service.getRebaseState()).isRebasing, false);
    assert.equal((await service.getCherryPickState()).isCherryPicking, false);
    assert.deepEqual(await service.getConflictFiles(), []);
  });

  it("commits staged changes with a message", async () => {
    await write("d.txt", "dee\n");
    await service.stageFile("d.txt");
    await service.commit("add d");
    assert.equal(await service.getLastCommitMessage(), "add d");
    assert.equal((await run(["rev-list", "--count", "HEAD"])).trim(), "3");
  });

  it("amends the previous commit", async () => {
    await write("b.txt", "bee\namended\n");
    await service.stageFile("b.txt");
    await service.commit("amended second", true);
    assert.notEqual((await run(["rev-parse", "HEAD"])).trim(), base);
    assert.equal(await service.getLastCommitMessage(), "amended second");
    assert.equal((await run(["rev-list", "--count", "HEAD"])).trim(), "2");
  });

  it("refuses to undo a commit on the main branch", async () => {
    await assert.rejects(() => service.undoCommit(base));
  });

  it("undoes the head commit on a feature branch", async () => {
    await service.createBranch("undo-me", base);
    await service.checkout("undo-me");
    const parent = (await run(["rev-parse", "HEAD~1"])).trim();
    await service.undoCommit(base);
    assert.equal((await run(["rev-parse", "HEAD"])).trim(), parent);
    const staged = await service.getWorkingTreeChanges();
    assert.ok(staged.some((f) => f.path === "b.txt"));
  });

  it("blames a file", async () => {
    const lines = await service.blame("a.txt");
    assert.equal(lines.length, 3);
    assert.ok(lines.every((l) => l.authorName === "Test"));
  });

  // ---------------------------------------------------------------- coverage

  it("filters the log by skip, author, date, file and branch", async () => {
    const bySkip = await service.getLog({ skip: 1, maxCount: 5 });
    assert.ok(bySkip.length >= 1);
    const byAuthor = await service.getLog({ author: "Test" });
    assert.ok(byAuthor.length >= 1);
    const bySince = await service.getLog({ since: "2000-01-01" });
    assert.ok(bySince.length >= 1);
    const byUntil = await service.getLog({ until: "2099-01-01" });
    assert.ok(byUntil.length >= 1);
    const byFile = await service.getLog({ file: "a.txt" });
    assert.ok(byFile.length >= 1);
    const byBranch = await service.getLog({ branch: "main" });
    assert.ok(byBranch.length >= 1);
  });

  it("resolves a hash search and ignores a hash-looking miss", async () => {
    const byHash = await service.getLog({ search: base.slice(0, 7) });
    assert.equal(byHash.length, 1);
    const missing = await service.getLog({ search: "deadbeef" });
    assert.deepEqual(missing, []);
  });

  it("computes the graph topology with a narrowing filter", async () => {
    const topology = await service.getGraphTopology({ search: "second" });
    assert.ok(topology.graphData.commits.length >= 1);
  });

  it("blames a file at a revision", async () => {
    const lines = await service.blameAt(base, "a.txt");
    assert.equal(lines.length, 3);
  });

  it("reports when a commit is not an ancestor of HEAD", async () => {
    await service.createBranch("side-ancestor", base);
    await service.checkout("side-ancestor");
    await write("side.txt", "side\n");
    await service.stageFile("side.txt");
    await service.commit("side commit");
    const sideHash = (await run(["rev-parse", "HEAD"])).trim();
    await service.checkout("main");
    await run(["reset", "-q", "--hard", base]);
    assert.equal(await service.isAncestorOfHead(sideHash), false);
  });

  it("reports git as unavailable outside a repository", async () => {
    const plain = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-plain-"));
    try {
      assert.equal(await new GitService(plain).checkGitAvailable(), false);
    } finally {
      await fs.rm(plain, { recursive: true, force: true });
    }
  });

  it("returns no remote branches when no remote is configured", async () => {
    const plain = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-noremote-"));
    try {
      await git(plain, ["init", "-q", "-b", "main"]);
      assert.deepEqual(await new GitService(plain).getRemoteBranches(), []);
    } finally {
      await fs.rm(plain, { recursive: true, force: true });
    }
  });

  it("treats an empty stage list as a no-op", async () => {
    await service.stageFiles([]);
    assert.deepEqual(await service.getWorkingTreeChanges(), []);
  });

  it("recognises the local-changes conflict message", () => {
    assert.equal(
      GitService.isLocalChangesConflict(
        "error: Your local changes to the following files would be overwritten",
      ),
      true,
    );
    assert.equal(GitService.isLocalChangesConflict("other error"), false);
  });

  it("refuses to undo a non-head commit and the initial commit", async () => {
    const first = (await run(["rev-list", "--max-parents=0", base])).trim();
    await assert.rejects(
      () => service.undoCommit(first),
      /Can only undo the HEAD commit/,
    );
    await service.createBranch("undo-initial", first);
    await service.checkout("undo-initial");
    await assert.rejects(() => service.undoCommit(first), /initial commit/);
  });

  it("refuses to push a detached HEAD", async () => {
    await service.checkoutCommit(base);
    await assert.rejects(
      () => service.pushAllUpToHere(base, "origin"),
      /detached HEAD/,
    );
  });
});
