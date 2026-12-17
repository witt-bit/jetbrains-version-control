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
    ["-c", "core.quotepath=false", "-c", "commit.gpgsign=false", ...args],
    { cwd, env: { ...process.env, LC_ALL: "C", ...env } },
  );
  return stdout;
}

/**
 * Flows that need a repository in a particular state: conflicts mid-merge,
 * shelves already written, worktrees on disk. They are kept out of
 * `gitService.ops.test.ts` (single-repository, reset-per-test) because each of
 * them leaves the tree in a state the reset would destroy.
 */
describe("GitService conflict, shelf and worktree flows", () => {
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

  /** Stage everything (including new files) and commit, as a user would. */
  const commitAll = async (message: string) => {
    await run(["add", "-A"]);
    await run(["commit", "-qm", message]);
  };

  const exists = async (name: string) => {
    try {
      await fs.access(path.join(repo, name));
      return true;
    } catch {
      return false;
    }
  };

  before(async () => {
    repo = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-flows-"));
    origin = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-flows-origin-"));
    await git(origin, ["init", "-q", "--bare", "-b", "main"]);
    await run(["init", "-q", "-b", "main"]);
    await run(["config", "user.email", "test@example.com"]);
    await run(["config", "user.name", "Test"]);
    await run(["remote", "add", "origin", origin]);
    // IDEA shelves live in .idea/shelf; keep them out of the status listing.
    await write(".gitignore", ".idea/\n");
    await write("a.txt", "one\ntwo\nthree\n");
    await run(["add", "."]);
    await run(["commit", "-qm", "first"]);
    base = (await run(["rev-parse", "HEAD"])).trim();
    service = new GitService(repo);
  });

  after(async () => {
    await fs.rm(repo, { recursive: true, force: true });
    await fs.rm(origin, { recursive: true, force: true });
  });

  beforeEach(async () => {
    // A leftover worktree would make every later checkout fail; remove them
    // all before resetting.
    const listed = await run(["worktree", "list", "--porcelain"]);
    for (const block of listed.split("\n\n")) {
      const line = block.split("\n")[0] ?? "";
      if (!line.startsWith("worktree ")) continue;
      const dir = line.slice("worktree ".length);
      if (dir !== repo) {
        await run(["worktree", "remove", "--force", dir]).catch(() => {});
      }
    }
    await run(["worktree", "prune"]).catch(() => {});
    await run(["cherry-pick", "--abort"]).catch(() => {});
    await run(["merge", "--abort"]).catch(() => {});
    await run(["rebase", "--abort"]).catch(() => {});
    await run(["stash", "clear"]).catch(() => {});
    // Reset to the recorded commit, not to `main`: a test that commits on main
    // would otherwise move the branch and leak its state into the next test.
    await run(["checkout", "-q", "-f", "main"]);
    await run(["reset", "-q", "--hard", base]);
    await run(["clean", "-q", "-fd"]);
    await run(["branch", "-D", "theirs"]).catch(() => {});
    service.invalidateCache();
  });

  // --------------------------------------------------------------- conflicts

  it("reports a clean merge state", async () => {
    assert.deepEqual(await service.getMergeState(), { isMerging: false });
    assert.deepEqual(await service.getCherryPickState(), {
      isCherryPicking: false,
    });
    assert.equal((await service.getRebaseState()).isRebasing, false);
    assert.deepEqual(await service.getConflictFiles(), []);
  });

  it("exposes the three stages of a conflicted file", async () => {
    await run(["checkout", "-q", "-b", "theirs"]);
    await write("conflict.txt", "theirs\n");
    await commitAll("theirs");
    await run(["checkout", "-q", "main"]);
    await write("conflict.txt", "ours\n");
    await commitAll("ours");
    await assert.rejects(service.merge("theirs"));

    const state = await service.getMergeState();
    assert.equal(state.isMerging, true);
    assert.ok(state.mergeHead);
    assert.deepEqual(await service.getConflictFiles(), ["conflict.txt"]);

    const versions = await service.getFileVersions("conflict.txt");
    assert.equal(versions.base.trim(), "");
    assert.equal(versions.ours.trim(), "ours");
    assert.equal(versions.theirs.trim(), "theirs");

    assert.match(await service.getDiff("HEAD", "theirs"), /conflict\.txt/);
  });

  it("accepts one side of a conflict and stages it", async () => {
    await run(["checkout", "-q", "-b", "theirs"]);
    await write("conflict.txt", "theirs\n");
    await commitAll("theirs");
    await run(["checkout", "-q", "main"]);
    await write("conflict.txt", "ours\n");
    await commitAll("ours");
    await assert.rejects(service.merge("theirs"));

    await service.acceptTheirs("conflict.txt");
    assert.equal(await read("conflict.txt"), "theirs\n");
    assert.deepEqual(await service.getConflictFiles(), []);

    await service.mergeContinue();
    assert.equal((await service.getMergeState()).isMerging, false);
    assert.equal(
      (await run(["log", "-1", "--format=%s"])).trim(),
      "Merge branch 'theirs'",
    );
    assert.equal(await read("conflict.txt"), "theirs\n");
  });

  it("accepts ours and aborts a merge", async () => {
    await run(["checkout", "-q", "-b", "theirs"]);
    await write("conflict.txt", "theirs\n");
    await commitAll("theirs");
    await run(["checkout", "-q", "main"]);
    await write("conflict.txt", "ours\n");
    await commitAll("ours");
    await assert.rejects(service.merge("theirs"));

    await service.acceptOurs("conflict.txt");
    assert.equal(await read("conflict.txt"), "ours\n");

    await service.mergeAbort();
    assert.equal((await service.getMergeState()).isMerging, false);
    // The abort restores the pre-merge state, which already had our version.
    assert.equal(await read("conflict.txt"), "ours\n");
  });

  it("saves resolved content to disk", async () => {
    await service.saveMergedContent("resolved.txt", "hand written\n");
    assert.equal(await read("resolved.txt"), "hand written\n");
  });

  it("stages an unmerged file on its own", async () => {
    await write("staged.txt", "x\n");
    await service.stageFile("staged.txt");
    assert.match(await service.getStagedFileDiff("staged.txt"), /staged\.txt/);
  });

  it("reports and aborts a conflicted cherry-pick", async () => {
    await run(["checkout", "-q", "-b", "theirs"]);
    await write("conflict.txt", "theirs\n");
    await commitAll("theirs");
    const pick = (await run(["rev-parse", "HEAD"])).trim();
    await run(["checkout", "-q", "main"]);
    await write("conflict.txt", "ours\n");
    await commitAll("ours");

    await assert.rejects(service.cherryPick(pick));
    const state = await service.getCherryPickState();
    assert.equal(state.isCherryPicking, true);
    assert.equal(state.cherryPickHead, pick);

    await service.cherryPickAction("abort");
    assert.equal((await service.getCherryPickState()).isCherryPicking, false);
  });

  it("skips a conflicted cherry-pick", async () => {
    await run(["checkout", "-q", "-b", "theirs"]);
    await write("conflict.txt", "theirs\n");
    await commitAll("theirs");
    const pick = (await run(["rev-parse", "HEAD"])).trim();
    await run(["checkout", "-q", "main"]);
    await write("conflict.txt", "ours\n");
    await commitAll("ours");

    await assert.rejects(service.cherryPick(pick));
    await service.cherryPickAction("skip");
    assert.equal((await service.getCherryPickState()).isCherryPicking, false);
    assert.equal(await read("conflict.txt"), "ours\n");
  });

  it("continues a cherry-pick once the conflict is resolved", async () => {
    await run(["checkout", "-q", "-b", "theirs"]);
    await write("conflict.txt", "theirs\n");
    await commitAll("theirs");
    const pick = (await run(["rev-parse", "HEAD"])).trim();
    await run(["checkout", "-q", "main"]);
    await write("conflict.txt", "ours\n");
    await commitAll("ours");

    await assert.rejects(service.cherryPick(pick));
    await write("conflict.txt", "merged\n");
    await service.cherryPickAction("continue");
    assert.equal((await service.getCherryPickState()).isCherryPicking, false);
    assert.equal(await read("conflict.txt"), "merged\n");
  });

  it("reports and aborts a rebase", async () => {
    await run(["checkout", "-q", "-b", "theirs"]);
    await write("conflict.txt", "theirs\n");
    await commitAll("theirs");
    await run(["checkout", "-q", "main"]);
    await write("conflict.txt", "ours\n");
    await commitAll("ours");

    await assert.rejects(service.rebase("theirs"));
    const state = await service.getRebaseState();
    assert.equal(state.isRebasing, true);

    await service.rebaseAction("abort");
    assert.equal((await service.getRebaseState()).isRebasing, false);
  });

  it("rebases a branch onto another one", async () => {
    await run(["checkout", "-q", "-b", "theirs"]);
    await write("conflict.txt", "theirs\n");
    await commitAll("theirs");
    await run(["checkout", "-q", "-B", "feature", "main"]);
    await write("feature.txt", "f\n");
    await commitAll("feature");

    await service.rebase("theirs");
    const log = await run(["log", "--format=%s"]);
    assert.match(log, /feature/);
    assert.match(log, /theirs/);
  });

  it("checks out and rebases in one step", async () => {
    await run(["checkout", "-q", "-b", "theirs"]);
    await write("conflict.txt", "theirs\n");
    await commitAll("theirs");
    await run(["checkout", "-q", "-B", "feature", "main"]);
    await write("feature.txt", "f\n");
    await commitAll("feature");

    await service.checkoutAndRebase("feature", "theirs");
    assert.equal(await service.getCurrentBranch(), "feature");
    assert.match(await run(["log", "--format=%s"]), /theirs/);
  });

  // ------------------------------------------------------------------ shelves

  it("shelves, lists, restores and drops git stashes", async () => {
    await write("a.txt", "changed\n");
    await write("new.txt", "untracked\n");
    await service.shelveChanges("my shelf");

    const shelves = await service.getShelves();
    assert.equal(shelves.length, 1);
    assert.equal(shelves[0].message, "my shelf");
    assert.equal(shelves[0].branch, "main");
    // `stash show --name-only` does not list untracked files, even though
    // `-u` stashes them; only the tracked half shows up here.
    assert.deepEqual(shelves[0].files, ["a.txt"]);
    assert.equal(shelves[0].date.length > 0, true);
    // Untracked files are stashed too (-u).
    assert.equal(await read("a.txt"), "one\ntwo\nthree\n");
    assert.equal(await exists("new.txt"), false);

    await service.unshelveChanges(shelves[0].id, false);
    assert.equal(await read("a.txt"), "changed\n");
    assert.equal(await exists("new.txt"), true);
    // Applied, not popped: the entry is still there.
    assert.equal((await service.getShelves()).length, 1);

    await service.deleteShelve((await service.getShelves())[0].id);
    assert.deepEqual(await service.getShelves(), []);
  });

  it("pops a shelf when asked to drop it", async () => {
    await write("a.txt", "changed\n");
    await service.shelveChanges("");
    const [entry] = await service.getShelves();
    // The default message keeps the entry findable.
    assert.equal(typeof entry.message, "string");
    await service.unshelveChanges(entry.id);
    assert.equal((await service.getShelves()).length, 0);
    assert.equal(await read("a.txt"), "changed\n");
  });

  it("shelves only the files it was given", async () => {
    await write("a.txt", "changed\n");
    await write("b.txt", "kept\n");
    await service.shelveChanges("partial", ["a.txt"]);

    const [entry] = await service.getShelves();
    assert.deepEqual(entry.files, ["a.txt"]);
    assert.equal(await read("a.txt"), "one\ntwo\nthree\n");
    assert.equal(await read("b.txt"), "kept\n");
  });

  it("refuses to create an empty IDEA shelf", async () => {
    await assert.rejects(service.ideaShelveChanges("nothing"), {
      message: "No changes to shelve",
    });
  });

  it("creates, lists, restores and deletes an IDEA shelf", async () => {
    await write("a.txt", "shelved content\n");
    await write("new.txt", "untracked\n");
    await service.ideaShelveChanges("my shelf");

    const shelves = await service.getIdeaShelves();
    assert.equal(shelves.length, 1);
    assert.equal(shelves[0].name, "my_shelf");
    assert.equal(shelves[0].description, "my shelf");
    // IDEA shelves list the untracked half too, unlike git stashes.
    assert.deepEqual(shelves[0].files.sort(), ["a.txt", "new.txt"]);
    // The working tree is reverted, including the new file.
    assert.equal(await read("a.txt"), "one\ntwo\nthree\n");
    assert.equal(await exists("new.txt"), false);
    assert.equal(await exists(".idea/shelf/my_shelf/shelved.patch"), true);

    await service.ideaUnshelveChanges("my_shelf", false);
    assert.equal(await read("a.txt"), "shelved content\n");
    assert.equal(await exists("new.txt"), true);
    assert.equal((await service.getIdeaShelves()).length, 1);

    await service.deleteIdeaShelf("my_shelf");
    assert.deepEqual(await service.getIdeaShelves(), []);
    assert.equal(await exists(".idea/shelf/my_shelf"), false);
  });

  it("drops an IDEA shelf when unshelving with drop", async () => {
    await write("a.txt", "shelved\n");
    await service.ideaShelveChanges("drop me");
    await service.ideaUnshelveChanges("drop_me", true);
    assert.deepEqual(await service.getIdeaShelves(), []);
    assert.equal(await read("a.txt"), "shelved\n");
  });

  it("shelves only the given files into an IDEA shelf", async () => {
    await write("a.txt", "shelved\n");
    await write("b.txt", "kept\n");
    await service.ideaShelveChanges("partial", ["a.txt"]);

    const [entry] = await service.getIdeaShelves();
    assert.deepEqual(entry.files, ["a.txt"]);
    assert.equal(await read("a.txt"), "one\ntwo\nthree\n");
    assert.equal(await read("b.txt"), "kept\n");
  });

  it("imports a patch as an IDEA shelf", async () => {
    await write("a.txt", "patched\n");
    const patch = await run(["diff"]);
    await run(["checkout", "--", "a.txt"]);
    await service.importPatchAsShelf("imported", patch);

    const [entry] = await service.getIdeaShelves();
    assert.equal(entry.name, "imported");
    assert.deepEqual(entry.files, ["a.txt"]);

    await service.ideaUnshelveChanges("imported", false);
    assert.equal(await read("a.txt"), "patched\n");
  });

  // ---------------------------------------------------------------- worktrees

  it("adds, lists and removes a worktree", async () => {
    const dir = path.join(repo, "..", `jgc-wt-${Date.now()}`);
    await service.addWorktree(dir, "main", "wt-branch");

    const trees = await service.listWorktrees();
    assert.equal(trees.length, 2);
    const added = trees.find((t) => t.branch === "wt-branch");
    assert.ok(added);
    // macOS resolves the temp dir through a /private symlink; compare the leaf.
    assert.equal(path.basename(added.path), path.basename(dir));
    const created = await fs.access(path.join(dir, "a.txt")).then(
      () => true,
      () => false,
    );
    assert.equal(created, true);

    await service.removeWorktree(dir);
    assert.equal((await service.listWorktrees()).length, 1);
  });

  it("reuses an existing branch in a new worktree only when forced", async () => {
    const dir = path.join(repo, "..", `jgc-wt-force-${Date.now()}`);
    await assert.rejects(service.addWorktree(dir, "main"));
    await service.addWorktree(dir, "main", undefined, true);
    assert.equal((await service.listWorktrees()).length, 2);
    await service.removeWorktree(dir);
  });

  it("prunes worktrees whose directory is gone", async () => {
    const dir = path.join(repo, "..", `jgc-wt-prune-${Date.now()}`);
    await service.addWorktree(dir, "main", "pruned");
    await fs.rm(dir, { recursive: true, force: true });
    await service.pruneWorktrees();
    assert.equal((await service.listWorktrees()).length, 1);
  });

  it("lists the local files matched by .worktreeinclude", async () => {
    assert.deepEqual(await service.listWorktreeIncludeFiles(), []);
    await write(".worktreeinclude", ".env\n");
    await write(".env", "SECRET=1\n");
    assert.deepEqual(await service.listWorktreeIncludeFiles(), [".env"]);
    // Tracked files are not copied into a worktree, so they are not listed.
    await run(["add", "-f", ".env"]);
    await run(["commit", "-qm", "track env"]);
    assert.deepEqual(await service.listWorktreeIncludeFiles(), []);
  });

  // ------------------------------------------------------------ single blocks

  it("commits one block without touching the index or the working tree", async () => {
    await write("a.txt", "one\nTWO\nthree\n");
    await run(["add", "a.txt"]);
    await write("a.txt", "one\nTWO\nTHREE\n");
    await run(["reset", "-q", "a.txt"]);
    await run(["add", "a.txt"]);
    await write("a.txt", "one\nTWO\nTHREE\n"); // index has TWO, worktree TWO+THREE

    const hash = await service.commitBlockChange(
      "a.txt",
      "one\ntwo\nTHREE\n",
      "only three",
    );

    assert.match(await run(["log", "-1", "--format=%s"]), /only three/);
    const committed = await run(["show", `${hash}:a.txt`]);
    assert.equal(committed, "one\ntwo\nTHREE\n");
    // Index and working tree untouched: both still carry the user's edits.
    assert.equal(await run(["show", ":a.txt"]), "one\nTWO\nTHREE\n");
    assert.equal(await read("a.txt"), "one\nTWO\nTHREE\n");
  });

  it("refuses a single-block commit on a detached HEAD", async () => {
    await run(["checkout", "-q", "--detach"]);
    await assert.rejects(service.commitBlockChange("a.txt", "x\n", "msg"), {
      message: "Cannot commit a single change in detached HEAD state",
    });
  });

  // -------------------------------------------------------------- rollback

  it("rolls a tracked file back to HEAD", async () => {
    await write("a.txt", "dirty\n");
    await run(["add", "a.txt"]);
    await service.rollbackFile("a.txt");
    assert.equal(await read("a.txt"), "one\ntwo\nthree\n");
    assert.deepEqual(await service.getWorkingTreeChanges(), []);
  });

  it("deletes a new file on rollback", async () => {
    await write("fresh.txt", "new\n");
    await run(["add", "fresh.txt"]);
    await service.rollbackFile("fresh.txt");
    assert.equal(await exists("fresh.txt"), false);
    assert.deepEqual(await service.getWorkingTreeChanges(), []);
  });

  // ------------------------------------------------------- small accessors

  it("reads a file at HEAD and tells whether it exists there", async () => {
    assert.equal(await service.showFileAtHead("a.txt"), "one\ntwo\nthree\n");
    assert.equal(await service.showFileAtHead("missing.txt"), undefined);
    assert.equal(await service.fileExistsInHead("a.txt"), true);
    assert.equal(await service.fileExistsInHead("missing.txt"), false);
  });

  it("reads the configured user", async () => {
    assert.deepEqual(await service.getCurrentUser(), {
      name: "Test",
      email: "test@example.com",
    });
    await run(["config", "user.name", "Someone Else"]);
    assert.deepEqual(await service.getCurrentUser(), {
      name: "Someone Else",
      email: "test@example.com",
    });
  });

  it("finds recent subjects by author", async () => {
    const mine =
      await service.getRecentCommitSubjectsByAuthor("test@example.com");
    assert.ok(mine.includes("first"));
    assert.deepEqual(
      await service.getRecentCommitSubjectsByAuthor("nobody"),
      [],
    );
  });

  it("shows staged and unstaged diffs of one path", async () => {
    await write("a.txt", "staged\n");
    await run(["add", "a.txt"]);
    await write("a.txt", "unstaged\n");
    assert.match(await service.getStagedFileDiff("a.txt"), /\+staged/);
    assert.match(await service.getUnstagedFileDiff("a.txt"), /\+unstaged/);
    assert.match(await service.getDiffBetweenBranches("main", "main"), /^$/);
  });

  it("pushes a tag and merges it", async () => {
    await run(["push", "-q", "origin", "main"]);
    await run(["tag", "v1"]);
    await service.pushTag("v1", "origin");
    const tags = await run(["ls-remote", "--tags", origin]);
    assert.match(tags, /v1/);
    await service.mergeTag("v1");
    assert.equal((await service.getMergeState()).isMerging, false);
  });

  it("pulls and pulls with rebase from origin", async () => {
    await run(["push", "-q", "origin", "main"]);
    const clone = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-clone-"));
    await git(clone, ["clone", "-q", origin, "."]);
    await git(clone, ["config", "user.email", "other@example.com"]);
    await git(clone, ["config", "user.name", "Other"]);
    await git(clone, ["commit", "-q", "--allow-empty", "-m", "upstream"]);
    await git(clone, ["push", "-q", "origin", "main"]);

    await service.fetch("origin");
    await service.pull("main");
    assert.match(await run(["log", "--format=%s"]), /upstream/);

    await git(clone, ["commit", "-q", "--allow-empty", "-m", "upstream 2"]);
    await git(clone, ["push", "-q", "origin", "main"]);
    await service.pullRebase("main");
    assert.match(await run(["log", "--format=%s"]), /upstream 2/);

    await fs.rm(clone, { recursive: true, force: true });
  });

  // ------------------------------------------------------- history editing

  it("drops the HEAD commit and keeps its changes", async () => {
    await write("a.txt", "second\n");
    await commitAll("second");

    await service.dropCommit((await run(["rev-parse", "HEAD"])).trim());

    assert.equal((await run(["log", "--format=%s"])).trim(), "first");
    // A mixed reset: the content survives in the working tree, unstaged.
    const status = await service.getWorkingTreeChanges();
    assert.deepEqual(
      status.map((f) => f.path),
      ["a.txt"],
    );
    await run(["checkout", "--", "a.txt"]);
  });

  it("drops an older commit, replays its diff into the working tree", async () => {
    await write("a.txt", "changed by middle\n");
    await commitAll("middle");
    const middle = (await run(["rev-parse", "HEAD"])).trim();
    await write("c.txt", "third\n");
    await commitAll("third");

    await service.dropCommit(middle);

    const subjects = await run(["log", "--format=%s"]);
    assert.match(subjects, /third/);
    assert.doesNotMatch(subjects, /middle/);
    // The dropped commit's diff is applied and left uncommitted.
    assert.equal(await read("a.txt"), "changed by middle\n");
    const status = await service.getWorkingTreeChanges();
    assert.equal(
      status.some((f) => f.path === "a.txt"),
      true,
    );
  });

  it("restores a dirty working tree around a non-HEAD drop", async () => {
    await write("a.txt", "changed by middle\n");
    await commitAll("middle");
    const middle = (await run(["rev-parse", "HEAD"])).trim();
    await write("c.txt", "third\n");
    await commitAll("third");
    // Uncommitted work in another file has to survive the rebase.
    await write("wip.txt", "in progress\n");

    await service.dropCommit(middle);

    assert.equal(await read("wip.txt"), "in progress\n");
    await run(["checkout", "--", "a.txt"]);
    await service.rollbackFile("wip.txt");
  });

  it("refuses to drop the initial commit", async () => {
    const initial = (await run(["rev-list", "--max-parents=0", "HEAD"])).trim();
    await run(["checkout", "-q", "-B", "only-initial", initial]);
    await assert.rejects(service.dropCommit(initial), {
      message: "Cannot drop the initial commit (no parent)",
    });
  });

  it("reverts a commit by creating its inverse", async () => {
    await write("a.txt", "to be reverted\n");
    await commitAll("change a");
    const target = (await run(["rev-parse", "HEAD"])).trim();

    await service.revertCommit(target);

    assert.match(await run(["log", "-1", "--format=%s"]), /^Revert/);
    assert.equal(await read("a.txt"), "one\ntwo\nthree\n");
  });

  it("restores one file from a commit's parent for each status", async () => {
    await write("a.txt", "edited\n");
    await write("added.txt", "brand new\n");
    await commitAll("edit a and add one");
    const hash = (await run(["rev-parse", "HEAD"])).trim();

    // Modified: pulled back to the parent version.
    await service.checkoutFileFromParent(hash, "a.txt", "modified");
    assert.equal(await read("a.txt"), "one\ntwo\nthree\n");

    // Added: removed from the working tree again.
    await service.checkoutFileFromParent(hash, "added.txt", "added");
    assert.equal(await exists("added.txt"), false);
    await run(["reset", "-q", "--hard", hash]);
  });

  it("lists the commits ahead of a remote branch", async () => {
    // Force: earlier tests pushed their own main to the same bare remote.
    await run(["push", "-qf", "origin", "main"]);
    await write("ahead.txt", "a\n");
    await commitAll("ahead one");

    const ahead = await service.getAheadCommits("main");
    assert.deepEqual(
      ahead.map((c) => c.subject),
      ["ahead one"],
    );
  });

  it("treats every commit as ahead when there is no upstream", async () => {
    const ahead = await service.getAheadCommits("main", "nosuchremote");
    assert.ok(ahead.length >= 1);
    assert.equal(ahead.at(-1)?.subject, "first");
  });

  it("can list ignored files", async () => {
    await write(".gitignore", ".idea/\nignored.txt\n");
    await run(["add", ".gitignore"]);
    await run(["commit", "-qm", "ignore"]);
    await write("ignored.txt", "x\n");

    const plain = await service.getStatus();
    assert.equal(
      plain.some((f) => f.path === "ignored.txt"),
      false,
    );

    const ignored = await service.getStatus({ ignored: true });
    assert.equal(
      ignored.some((f) => f.path === "ignored.txt"),
      true,
    );
  });

  // ------------------------------------------------------ smaller commands

  it("stages and unstages files one by one and in bulk", async () => {
    await write("a.txt", "staged\n");
    await write("b.txt", "also\n");

    await service.stageFile("a.txt");
    assert.equal(
      (await service.getStatus()).find((f) => f.path === "a.txt")?.indexStatus,
      "M",
    );
    await service.unstageFile("a.txt");
    // Unstaged, but still tracked: a space in the index column.
    assert.equal(
      (await service.getStatus()).find((f) => f.path === "a.txt")?.indexStatus,
      " ",
    );

    await service.stageAll();
    assert.equal(
      (await service.getStatus()).filter((f) => f.indexStatus !== "?").length,
      2,
    );
    await service.unstageAll();
    // Nothing is left in the index: tracked files are " M"/" D", new are "??".
    assert.equal(
      (await service.getStatus()).every(
        (f) => f.indexStatus === " " || f.indexStatus === "?",
      ),
      true,
    );
  });

  it("explains a checkout blocked by local changes and can resolve it", async () => {
    await run(["checkout", "-q", "-b", "other"]);
    await write("a.txt", "on other\n");
    await commitAll("other changes");
    await run(["checkout", "-q", "main"]);
    // The same file edited locally: plain git refuses to overwrite it.
    await write("a.txt", "local edit\n");

    assert.equal(await service.branchExists("other"), true);
    await assert.rejects(service.checkout("other"));

    // Smart checkout stashes, switches and re-applies — and says so when the
    // two versions collide, instead of leaving the user with a raw git error.
    await assert.rejects(service.smartCheckout("other"), {
      message: /could not be re-applied automatically/,
    });
    assert.equal(await service.getCurrentBranch(), "other");
    // The stash was popped and left a conflict for the user to resolve.
    assert.match(await read("a.txt"), /<<<<<<< /);

    await run(["checkout", "-q", "-f", "main"]);
    await service.forceCheckout("other");
    assert.equal(await read("a.txt"), "on other\n");
  });

  it("renames and deletes branches", async () => {
    await run(["checkout", "-q", "-b", "old-name"]);
    await write("c.txt", "unmerged\n");
    await commitAll("unmerged work");
    await service.renameBranch("old-name", "new-name");
    assert.equal(await service.getCurrentBranch(), "new-name");
    assert.equal(await service.branchExists("old-name"), false);

    await run(["checkout", "-q", "main"]);
    // Unmerged branch: refused unless forced.
    await assert.rejects(service.deleteBranch("new-name"));
    await service.deleteBranch("new-name", true);
    assert.equal(await service.branchExists("new-name"), false);
  });

  it("manages remotes", async () => {
    await service.addRemote("fork", "https://example.com/fork.git");
    let urls = await service.getRemoteUrls();
    assert.deepEqual(
      urls.find((u) => u.name === "fork"),
      { name: "fork", url: "https://example.com/fork.git" },
    );

    await service.setRemoteUrl("fork", "https://example.com/moved.git");
    urls = await service.getRemoteUrls();
    assert.equal(
      urls.find((u) => u.name === "fork")?.url,
      "https://example.com/moved.git",
    );

    await service.renameRemote("fork", "upstream");
    urls = await service.getRemoteUrls();
    assert.equal(
      urls.some((u) => u.name === "fork"),
      false,
    );
    assert.equal(
      urls.some((u) => u.name === "upstream"),
      true,
    );

    await service.removeRemote("upstream");
    assert.equal(
      (await service.getRemoteUrls()).some((u) => u.name === "upstream"),
      false,
    );
  });

  it("creates, checks out, merges, pushes and deletes tags", async () => {
    await run(["push", "-qf", "origin", "main"]);
    await write("a.txt", "tagged\n");
    await commitAll("tagged");
    const head = (await run(["rev-parse", "HEAD"])).trim();
    // The repository is shared by the whole file, so earlier cases may have
    // left tags behind; pick names that cannot collide.
    await service.createTag("cases-a", head);
    await service.createTag("cases-b", head, "release one");

    const tags = await service.getTags();
    assert.equal(tags.filter((t) => t.name.startsWith("cases-")).length, 2);

    // Merging a tag that is already contained is a no-op, not an error.
    await service.mergeTag("cases-b");
    assert.equal(await service.showTagDiff("cases-b"), "");
    // `git push` writes its progress to stderr, so the stdout is empty; the
    // tag itself is what matters.
    assert.equal(typeof (await service.pushTag("cases-b", "origin")), "string");

    await service.checkoutTag("cases-a");
    assert.equal(await service.getCurrentBranch(), null);
    await run(["checkout", "-q", "main"]);

    await service.deleteTag("cases-a");
    assert.equal(
      (await service.getTags()).some((t) => t.name === "cases-a"),
      false,
    );
    await service.deleteTag("cases-b");
  });

  it("labels and exports a commit", async () => {
    await write("a.txt", "labelled\n");
    await commitAll("a useful subject");
    const hash = (await run(["rev-parse", "HEAD"])).trim();

    // Leave a local edit behind so the diff against the commit is non-empty.
    await write("a.txt", "local edit\n");

    const label = await service.getCommitLabel(hash);
    assert.equal(label.subject, "a useful subject");
    assert.equal(label.short.length, 7);

    assert.ok((await service.getRepoTreeAtRevision(hash)).includes("a.txt"));
    assert.match(await service.getDiffWithLocal(hash), /labelled/);
    assert.match(await service.getPatchForCommit(hash), /a useful subject/);
  });

  it("checks out a commit and a single file from it", async () => {
    await write("a.txt", "from commit\n");
    await commitAll("one");
    const hash = (await run(["rev-parse", "HEAD"])).trim();
    await write("a.txt", "after\n");
    await commitAll("two");

    await service.checkoutCommit(hash);
    assert.equal(await service.getCurrentBranch(), null);
    assert.equal(await read("a.txt"), "from commit\n");

    await run(["checkout", "-q", "main"]);
    await service.checkoutFileFromCommit(hash, "a.txt");
    assert.equal(await read("a.txt"), "from commit\n");
    await run(["checkout", "--", "a.txt"]);
  });

  it("pushes everything up to a commit", async () => {
    await run(["push", "-qf", "origin", "main"]);
    await write("a.txt", "one more\n");
    await commitAll("one more");
    const hash = (await run(["rev-parse", "HEAD"])).trim();

    await service.pushAllUpToHere(hash, "origin");
    const remoteHead = (
      await run(["--git-dir", origin, "rev-parse", "main"])
    ).trim();
    assert.equal(remoteHead, hash);
  });

  it("commits and pushes in one step", async () => {
    await run(["push", "-qf", "origin", "main"]);
    await write("a.txt", "combined\n");
    await run(["add", "-A"]);

    await service.commitAndPush("combined");

    const remoteHead = (
      await run(["--git-dir", origin, "rev-parse", "main"])
    ).trim();
    assert.equal(remoteHead, (await run(["rev-parse", "HEAD"])).trim());
    assert.match(await run(["log", "-1", "--format=%s"]), /combined/);
  });

  it("undoes a commit, keeping its changes staged", async () => {
    // Undo is refused on main, like IDEA: the commit is duplicated there.
    const mainHead = (await run(["rev-parse", "HEAD"])).trim();
    await assert.rejects(service.undoCommit(mainHead), {
      message: "Cannot undo commit on main branch",
    });

    await run(["checkout", "-q", "-b", "topic"]);
    await write("a.txt", "undo me\n");
    await commitAll("to undo");
    const hash = (await run(["rev-parse", "HEAD"])).trim();

    await service.undoCommit(hash);

    assert.equal((await run(["log", "-1", "--format=%s"])).trim(), "first");
    const status = await service.getStatus();
    assert.equal(status.find((f) => f.path === "a.txt")?.indexStatus, "M");
  });

  it("reports the conflict version of each side of a file", async () => {
    await run(["checkout", "-q", "-b", "theirs"]);
    await write("a.txt", "theirs\n");
    await commitAll("theirs");
    await run(["checkout", "-q", "main"]);
    await write("a.txt", "ours\n");
    await commitAll("ours");
    await assert.rejects(service.merge("theirs"));

    assert.deepEqual(await service.getConflictFiles(), ["a.txt"]);
    const versions = await service.getFileVersions("a.txt");
    assert.equal(versions.ours, "ours\n");
    assert.equal(versions.theirs, "theirs\n");

    await service.acceptOurs("a.txt");
    assert.equal(await read("a.txt"), "ours\n");
    await service.mergeAbort();
  });

  it("reads refs from the log: HEAD, tag, remote and a slashy local branch", async () => {
    await run(["checkout", "-q", "-B", "dev/sub"]);
    await write("a.txt", "slashy\n");
    await commitAll("on dev/sub");
    const head = (await run(["rev-parse", "HEAD"])).trim();
    await service.createTag("log-tag", head);
    await run(["push", "-qf", "origin", "dev/sub:refs/heads/dev/sub"]);

    const log = await service.getLog({ branch: "dev/sub", maxCount: 1 });
    const refs = log[0]?.refs ?? [];
    const kinds = refs.map((r) => `${r.type}:${r.name}`);

    // origin is a real remote, so its ref is a remote branch.
    assert.ok(kinds.includes("tag:log-tag"));
    assert.ok(kinds.includes("branch:dev/sub"));
    assert.ok(kinds.includes("remote-branch:origin/dev/sub"));

    await service.deleteTag("log-tag");
    await run(["checkout", "-q", "main"]);
    await run(["branch", "-q", "-D", "dev/sub"]);
  });

  it("tells a local slashed branch apart from a remote-tracking one", async () => {
    await run(["checkout", "-q", "-B", "user/feature"]);
    await write("a.txt", "local only\n");
    await commitAll("local slashed");

    const log = await service.getLog({ branch: "user/feature", maxCount: 1 });
    const kinds = (log[0]?.refs ?? []).map((r) => r.type);
    // No remote named "user": this is a local branch despite the slash.
    assert.equal(kinds.includes("remote-branch"), false);
    assert.equal(kinds.includes("branch"), true);

    await run(["checkout", "-q", "main"]);
    await run(["branch", "-q", "-D", "user/feature"]);
  });

  it("shelves an empty and a newline-less file without corrupting them", async () => {
    await write("empty.txt", "");
    await write("no-newline.txt", "tail");
    await service.ideaShelveChanges("edge cases");
    const shelves = await service.getIdeaShelves();
    const shelf = shelves.find((s) => s.description === "edge cases");
    assert.ok(shelf);

    assert.equal(await exists("empty.txt"), false);
    assert.equal(await exists("no-newline.txt"), false);

    await service.ideaUnshelveChanges(shelf.name, true);
    assert.equal(await read("empty.txt"), "");
    assert.equal(await read("no-newline.txt"), "tail");
  });

  it("keeps a second shelf with the same description apart", async () => {
    await write("a.txt", "first shelf\n");
    await service.ideaShelveChanges("duplicate");
    await write("a.txt", "second shelf\n");
    await service.ideaShelveChanges("duplicate");

    const names = (await service.getIdeaShelves())
      .filter((s) => s.description === "duplicate")
      .map((s) => s.name);
    assert.equal(names.length, 2);
    assert.notEqual(names[0], names[1]);
    for (const name of names) await service.deleteIdeaShelf(name);
    await run(["checkout", "--", "a.txt"]);
  });

  it("reports a shelf that cannot be applied", async () => {
    await assert.rejects(service.ideaUnshelveChanges("no-such-shelf"), {
      message: /Failed to apply shelf "no-such-shelf"/,
    });
    // Deleting something that is not there is not an error.
    await service.deleteIdeaShelf("no-such-shelf");
  });

  it("reads the last and the recent commit messages", async () => {
    await write("a.txt", "message one\n");
    await commitAll("message one");
    await write("a.txt", "message two\n");
    await commitAll("message two");

    assert.equal(await service.getLastCommitMessage(), "message two");
    const recent = await service.getRecentCommitMessages(5);
    assert.deepEqual(recent.slice(0, 2), ["message two", "message one"]);
  });

  it("resolves the default remote, falling back to origin", async () => {
    assert.equal(await service.getDefaultRemote("main"), "origin");
    await service.addRemote("backup", "https://example.com/backup.git");
    // `backup` is configured but has no branch of its own, so origin wins.
    assert.equal(await service.getDefaultRemote("main"), "origin");
    await service.removeRemote("backup");
  });
});
