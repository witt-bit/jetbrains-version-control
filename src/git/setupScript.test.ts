import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { runSetupScript } from "./setupScript.ts";

async function withScript(body: string, mode: number) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-setup-"));
  const script = path.join(dir, "setup.sh");
  await fs.writeFile(script, `#!/bin/sh\n${body}`, { mode });
  await fs.chmod(script, mode);
  return { dir, script };
}

describe("runSetupScript", () => {
  it("passes the worktree path as the only argument and cwd", async () => {
    const { dir, script } = await withScript(
      'printf "%s|%s" "$1" "$(pwd)"\n',
      0o755,
    );
    const result = await runSetupScript(script, dir);
    assert.equal(result.started, true);
    assert.equal(result.ok, true);
    // $1 is passed verbatim; the shell's pwd resolves symlinks (macOS /var).
    assert.equal(result.output, `${dir}|${await fs.realpath(dir)}`);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("reports a script that ran and failed, keeping its output", async () => {
    const { dir, script } = await withScript(
      'echo "boom" >&2\nexit 3\n',
      0o755,
    );
    const result = await runSetupScript(script, dir);
    assert.equal(result.started, true);
    assert.equal(result.ok, false);
    assert.ok(result.output.includes("boom"));
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("treats a missing script as never started", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "jgc-setup-"));
    const result = await runSetupScript(path.join(dir, "nope.sh"), dir);
    assert.equal(result.started, false);
    assert.equal(result.ok, false);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("treats a script without the execute bit as never started", async () => {
    const { dir, script } = await withScript("echo hi\n", 0o644);
    const result = await runSetupScript(script, dir);
    assert.equal(result.started, false);
    assert.equal(result.ok, false);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("trims the combined output to the tail", async () => {
    const { dir, script } = await withScript(
      "yes line | head -c 20000\nexit 1\n",
      0o755,
    );
    const result = await runSetupScript(script, dir);
    assert.equal(result.ok, false);
    assert.ok(result.output.length <= 4000);
    await fs.rm(dir, { recursive: true, force: true });
  });
});
