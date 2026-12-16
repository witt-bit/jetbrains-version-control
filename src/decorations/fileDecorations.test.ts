import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import type { FileStatus } from "../git/types.ts";
import { installVscodeStub } from "../test/vscodeStub.ts";

const stub = installVscodeStub({});
let FileDecorationController: typeof import("./fileDecorations.ts").FileDecorationController;
before(async () => {
  ({ FileDecorationController } = await import("./fileDecorations.ts"));
});

const status = (
  path: string,
  indexStatus: string,
  workTreeStatus: string,
  extra: Partial<FileStatus> = {},
): FileStatus => ({ path, indexStatus, workTreeStatus, ...extra });

function makeController(statuses: FileStatus[] = []) {
  const changed: unknown[] = [];
  const registration = { dispose: () => {} };
  (stub as Record<string, unknown>).window = {
    registerFileDecorationProvider: (provider: {
      onDidChangeFileDecorations: (fn: (u: unknown) => void) => void;
    }) => {
      // Capture the event so the test can observe refreshes.
      provider.onDidChangeFileDecorations((uri: unknown) => changed.push(uri));
      return registration;
    },
  };
  const service = {
    getStatus: async () => statuses,
  } as unknown as import("../git/gitService.ts").GitService;
  const controller = new FileDecorationController("/repo", service);
  return { controller, changed };
}

describe("FileDecorationController", () => {
  it("returns nothing before the first refresh", () => {
    const { controller } = makeController();
    assert.equal(
      controller.provideFileDecoration({
        scheme: "file",
        fsPath: "/repo/src/a.ts",
      } as never),
      undefined,
    );
  });

  it("decorates a changed file with its state colour", async () => {
    const { controller } = makeController([status("src/a.ts", " ", "M")]);
    await controller.refresh();
    const deco = controller.provideFileDecoration({
      scheme: "file",
      fsPath: "/repo/src/a.ts",
    } as never);
    assert.equal(deco?.color?.id, "jgc.decoration.modified");
    assert.equal(deco?.propagate, false);
  });

  it("propagates colour for a directory entry and strips its trailing slash", async () => {
    const { controller } = makeController([status("dist/", "?", "?")]);
    await controller.refresh();
    const deco = controller.provideFileDecoration({
      scheme: "file",
      fsPath: "/repo/dist/app.js",
    } as never);
    // The key stored is `dist`, so `dist/app.js` itself is not a key.
    assert.equal(deco, undefined);
    const dir = controller.provideFileDecoration({
      scheme: "file",
      fsPath: "/repo/dist",
    } as never);
    assert.equal(dir?.color?.id, "jgc.decoration.untracked");
    assert.equal(dir?.propagate, true);
  });

  it("ignores non-file uris", async () => {
    const { controller } = makeController([status("src/a.ts", " ", "M")]);
    await controller.refresh();
    assert.equal(
      controller.provideFileDecoration({
        scheme: "git-brains",
        fsPath: "/repo/src/a.ts",
      } as never),
      undefined,
    );
  });

  it("drops decorations for files that became clean", async () => {
    let current: FileStatus[] = [status("src/a.ts", " ", "M")];
    (stub as Record<string, unknown>).window = {
      registerFileDecorationProvider: () => ({ dispose: () => {} }),
    };
    const controller = new FileDecorationController("/repo", {
      getStatus: async () => current,
    } as unknown as import("../git/gitService.ts").GitService);
    await controller.refresh();
    assert.ok(
      controller.provideFileDecoration({
        scheme: "file",
        fsPath: "/repo/src/a.ts",
      } as never),
    );
    current = [];
    await controller.refresh();
    assert.equal(
      controller.provideFileDecoration({
        scheme: "file",
        fsPath: "/repo/src/a.ts",
      } as never),
      undefined,
    );
  });

  it("clears all decorations when disabled and reports them changed", async () => {
    const { controller, changed } = makeController([
      status("src/a.ts", " ", "M"),
    ]);
    await controller.refresh();
    controller.setEnabled(false);
    await controller.refresh();
    assert.equal(
      controller.provideFileDecoration({
        scheme: "file",
        fsPath: "/repo/src/a.ts",
      } as never),
      undefined,
    );
    assert.ok(changed.length > 0);
  });

  it("survives a failing git status call", async () => {
    (stub as Record<string, unknown>).window = {
      registerFileDecorationProvider: () => ({ dispose: () => {} }),
    };
    const broken = new FileDecorationController("/repo", {
      getStatus: async () => {
        throw new Error("git failed");
      },
    } as unknown as import("../git/gitService.ts").GitService);
    await broken.refresh();
    assert.equal(
      broken.provideFileDecoration({
        scheme: "file",
        fsPath: "/repo/src/a.ts",
      } as never),
      undefined,
    );
  });
});
