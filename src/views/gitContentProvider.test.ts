import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

installVscodeStub({});

let GIT_BRAINS_SCHEME: typeof import("./gitContentProvider.ts").GIT_BRAINS_SCHEME;
let GitContentProvider: typeof import("./gitContentProvider.ts").GitContentProvider;
before(async () => {
  ({ GIT_BRAINS_SCHEME, GitContentProvider } = await import(
    "./gitContentProvider.ts"
  ));
});

function uri(path: string, query = "") {
  return {
    scheme: GIT_BRAINS_SCHEME,
    path,
    query,
    toString: () => `${GIT_BRAINS_SCHEME}:${path}?${query.replace(/^\?/, "")}`,
  } as never;
}

const service = (overrides: Record<string, unknown> = {}) =>
  ({
    getFileContent: async (_ref: string, path: string) => `content of ${path}`,
    getFileContentBuffer: async (_ref: string, path: string) =>
      Buffer.from(`bytes of ${path}`),
    ...overrides,
  }) as unknown as import("../git/gitService.ts").GitService;

describe("GitContentProvider", () => {
  it("serves the revision content for a ref and path", async () => {
    const provider = new GitContentProvider(service());
    const text = await provider.provideTextDocumentContent(
      uri("/src/a.ts", "?ref=abc123"),
    );
    assert.equal(text, "content of src/a.ts");
  });

  it("returns empty text when the ref or path is missing", async () => {
    const provider = new GitContentProvider(service());
    assert.equal(await provider.provideTextDocumentContent(uri("/a.ts")), "");
    assert.equal(
      await provider.provideTextDocumentContent(uri("/", "?ref=abc")),
      "",
    );
  });

  it("prefers externally supplied content over git", async () => {
    const provider = new GitContentProvider(service());
    provider.setExternalContentMap(
      new Map([["git-brains:/shelf.diff?ref=x", "SHELF"]]),
    );
    assert.equal(
      await provider.provideTextDocumentContent(uri("/shelf.diff", "?ref=x")),
      "SHELF",
    );
  });

  it("reads binary content as bytes", async () => {
    const provider = new GitContentProvider(service());
    const bytes = await provider.readFile(uri("/logo.png", "?ref=abc"));
    assert.equal(Buffer.from(bytes).toString(), "bytes of logo.png");
  });

  it("returns empty bytes without a ref", async () => {
    const provider = new GitContentProvider(service());
    assert.equal((await provider.readFile(uri("/logo.png"))).length, 0);
  });

  it("stats as a zero-size file and has no directory entries", async () => {
    const provider = new GitContentProvider(service());
    const stat = await provider.stat(uri("/a.ts", "?ref=abc"));
    assert.equal(stat.size, 0);
    assert.deepEqual(await provider.readDirectory(), []);
  });

  it("refuses writes, deletes and renames", () => {
    const provider = new GitContentProvider(service());
    assert.throws(() => provider.writeFile(), /Read-only git content/);
    assert.throws(() => provider.delete(), /Read-only git content/);
    assert.throws(() => provider.rename(), /Read-only git content/);
  });

  it("disposes its watch registration", () => {
    const provider = new GitContentProvider(service());
    const disposable = provider.watch();
    assert.equal(typeof disposable.dispose, "function");
    disposable.dispose();
  });
});
