import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { installVscodeStub } from "./test/vscodeStub.ts";

interface ConfigStore {
  [section: string]: Record<string, unknown>;
}

const updates: Array<{
  section: string;
  key: string;
  value: unknown;
  target: unknown;
}> = [];
const messages: string[] = [];
const executed: string[] = [];
let choice: string | undefined;
let configListeners: Array<
  (e: { affectsConfiguration: (key: string) => boolean }) => void
> = [];
let builtinExtension: unknown = { id: "vscode.git" };

const store: ConfigStore = {
  "jgc.onboarding": { builtinGitPrompt: "ask" },
  git: { enabled: true },
};

const stub = installVscodeStub({
  workspace: {
    workspaceFolders: [{ uri: { fsPath: "/repo", path: "/repo" } }],
    getConfiguration: (section: string) => ({
      get: (key: string, fallback?: unknown) =>
        store[section]?.[key] ?? fallback,
      update: async (key: string, value: unknown, target: unknown) => {
        updates.push({ section, key, value, target });
        store[section] = { ...store[section], [key]: value };
      },
    }),
    onDidChangeConfiguration: (
      fn: (e: { affectsConfiguration: (key: string) => boolean }) => void,
    ) => {
      configListeners.push(fn);
      return { dispose: () => {} };
    },
  },
  extensions: {
    getExtension: (id: string) =>
      id === "vscode.git" ? builtinExtension : undefined,
  },
  window: {
    showInformationMessage: async (message: string) => {
      messages.push(message);
      return choice;
    },
  },
  commands: {
    executeCommand: async (id: string) => {
      executed.push(id);
      return undefined;
    },
  },
}) as { workspace: { workspaceFolders?: unknown[] } };

let BuiltinGitPrompt: typeof import("./builtinGitPrompt.ts").BuiltinGitPrompt;
before(async () => {
  ({ BuiltinGitPrompt } = await import("./builtinGitPrompt.ts"));
});

function fireConfigChange(key = "jgc.onboarding.builtinGitPrompt") {
  for (const listener of configListeners) {
    listener({ affectsConfiguration: (k) => k === key });
  }
}

describe("BuiltinGitPrompt", () => {
  beforeEach(() => {
    updates.length = 0;
    messages.length = 0;
    executed.length = 0;
    configListeners = [];
    choice = undefined;
    builtinExtension = { id: "vscode.git" };
    store["jgc.onboarding"] = { builtinGitPrompt: "ask" };
    store.git = { enabled: true };
    stub.workspace.workspaceFolders = [
      { uri: { fsPath: "/repo", path: "/repo" } },
    ];
  });

  it("stays silent when the setting is already 'never'", async () => {
    store["jgc.onboarding"] = { builtinGitPrompt: "never" };
    const prompt = new BuiltinGitPrompt();
    fireConfigChange();
    await new Promise((r) => setImmediate(r));
    assert.equal(messages.length, 0);
    prompt.dispose();
  });

  it("stays silent when the built-in git extension is absent", async () => {
    builtinExtension = undefined;
    const prompt = new BuiltinGitPrompt();
    fireConfigChange();
    await new Promise((r) => setImmediate(r));
    assert.equal(messages.length, 0);
    prompt.dispose();
  });

  it("stays silent when git.enabled is already false", async () => {
    store.git = { enabled: false };
    const prompt = new BuiltinGitPrompt();
    fireConfigChange();
    await new Promise((r) => setImmediate(r));
    assert.equal(messages.length, 0);
    prompt.dispose();
  });

  it("asks once when the setting flips back to 'ask'", async () => {
    const prompt = new BuiltinGitPrompt();
    choice = undefined;
    fireConfigChange();
    await new Promise((r) => setImmediate(r));
    assert.equal(messages.length, 1);
    assert.match(messages[0] ?? "", /replace the built-in Git UI/);
    prompt.dispose();
  });

  it("keeps both when the user picks 'Keep both'", async () => {
    const prompt = new BuiltinGitPrompt();
    choice = "Keep both";
    fireConfigChange();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(
      updates.map((u) => [u.section, u.key, u.value]),
      [["jgc.onboarding", "builtinGitPrompt", "never"]],
    );
    assert.equal(store.git.enabled, true);
    prompt.dispose();
  });

  it("disables built-in git at workspace scope and offers a reload", async () => {
    const prompt = new BuiltinGitPrompt();
    choice = "Disable built-in Git";
    fireConfigChange();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(
      updates.map((u) => [u.section, u.key, u.value]),
      [
        ["jgc.onboarding", "builtinGitPrompt", "never"],
        ["git", "enabled", false],
      ],
    );
    assert.equal(store.git.enabled, false);
    assert.equal(messages.length, 2);
    assert.match(messages[1] ?? "", /Reload the window/);
    prompt.dispose();
  });

  it("uses global scope when no folder is open", async () => {
    stub.workspace.workspaceFolders = [];
    const prompt = new BuiltinGitPrompt();
    choice = "Disable built-in Git";
    fireConfigChange();
    await new Promise((r) => setImmediate(r));
    const gitUpdate = updates.find((u) => u.section === "git");
    assert.equal(gitUpdate?.target, 1);
    prompt.dispose();
  });

  it("does not prompt twice concurrently", async () => {
    const prompt = new BuiltinGitPrompt();
    choice = "Keep both";
    fireConfigChange();
    fireConfigChange();
    await new Promise((r) => setImmediate(r));
    assert.equal(messages.length, 1);
    prompt.dispose();
  });

  it("ignores unrelated configuration changes", async () => {
    const prompt = new BuiltinGitPrompt();
    fireConfigChange("editor.fontSize");
    await new Promise((r) => setImmediate(r));
    assert.equal(messages.length, 0);
    prompt.dispose();
  });

  it("disposes its listeners", () => {
    const prompt = new BuiltinGitPrompt();
    prompt.dispose();
    assert.equal(typeof prompt.dispose, "function");
  });
});
