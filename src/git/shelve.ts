import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

/** Runs one git command in the repository and resolves with stdout. */
export type GitRunner = (
  args: string[],
  env?: Record<string, string | undefined>,
) => Promise<string>;

/**
 * Shelve only the given paths and leave every other staged / unstaged change
 * untouched.
 *
 * `git stash push --staged -- <paths>` ignores the pathspec (verified: it
 * stashes every staged file), so the selection has to be expressed through the
 * index. The real index is never rewritten: a throwaway index holding HEAD plus
 * the selected paths is passed to git via GIT_INDEX_FILE, and `--staged` reads
 * from it. Afterwards the selected paths are unstaged in the real index so the
 * working tree agrees with the stash that was just made.
 *
 * `--literal-pathspecs` is required: without it a name like `f [1].txt` is read
 * as a glob and also matches `f 1.txt`.
 */
export async function shelveSelectedPaths(
  run: GitRunner,
  message: string,
  filePaths: string[],
): Promise<void> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-shelf-"));
  const env = { GIT_INDEX_FILE: path.join(tempDir, "index") };
  try {
    await run(["read-tree", "HEAD"], env);
    await run(["--literal-pathspecs", "add", "-A", "--", ...filePaths], env);
    await run(
      [
        "--literal-pathspecs",
        "stash",
        "push",
        "--staged",
        "-m",
        message || "Shelved changes",
      ],
      env,
    );
    await run([
      "--literal-pathspecs",
      "reset",
      "-q",
      "HEAD",
      "--",
      ...filePaths,
    ]);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}
