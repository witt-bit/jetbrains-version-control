import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { describe, it } from "node:test";

// `node --test` is invoked from the repository root (package.json test:unit).
const repo = process.cwd();

function unionMembers(source: string, name: string): string[] {
  const match = new RegExp(`export type ${name} =([\\s\\S]*?);\\n`).exec(
    source,
  );
  assert.ok(match, `missing union ${name}`);
  return [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

async function read(rel: string): Promise<string> {
  return fs.readFile(path.join(repo, rel), "utf-8");
}

/**
 * AGENTS.md: the host and webview protocol files must hold byte-identical
 * CommandType and EventType unions. A command added on one side only used to
 * compile and then fail at runtime with "Unknown command".
 */
describe("bridge protocol parity", () => {
  it("declares the same commands on both sides", async () => {
    const host = unionMembers(
      await read("src/messages/protocol.ts"),
      "CommandType",
    );
    const web = unionMembers(
      await read("webview/src/shared/bridge/types.ts"),
      "CommandType",
    );
    assert.deepEqual(host, web);
  });

  it("declares the same events on both sides", async () => {
    const host = unionMembers(
      await read("src/messages/protocol.ts"),
      "EventType",
    );
    const web = unionMembers(
      await read("webview/src/shared/bridge/types.ts"),
      "EventType",
    );
    assert.deepEqual(host, web);
  });

  it("has no duplicate command names", async () => {
    const host = unionMembers(
      await read("src/messages/protocol.ts"),
      "CommandType",
    );
    assert.equal(new Set(host).size, host.length);
  });
});
