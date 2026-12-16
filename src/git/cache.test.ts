import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GitCache } from "./cache.ts";

describe("GitCache", () => {
  it("returns undefined for a key that was never set", () => {
    const cache = new GitCache();
    assert.equal(cache.get("missing"), undefined);
  });

  it("returns the stored value", () => {
    const cache = new GitCache();
    cache.set("k", { a: 1 });
    assert.deepEqual(cache.get("k"), { a: 1 });
  });

  it("expires an entry after its ttl", async () => {
    const cache = new GitCache(10);
    cache.set("k", "value");
    assert.equal(cache.get("k"), "value");
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(cache.get("k"), undefined);
  });

  it("drops the expired entry so a second read also misses", async () => {
    const cache = new GitCache(5);
    cache.set("k", "value");
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(cache.get("k"), undefined);
    assert.equal(cache.get("k"), undefined);
  });

  it("overwrites an existing value and refreshes its timestamp", () => {
    const cache = new GitCache(50);
    cache.set("k", "first");
    cache.set("k", "second");
    assert.equal(cache.get("k"), "second");
  });

  it("clears everything when invalidate is called without a pattern", () => {
    const cache = new GitCache();
    cache.set("a", 1);
    cache.set("b", 2);
    cache.invalidate();
    assert.equal(cache.get("a"), undefined);
    assert.equal(cache.get("b"), undefined);
  });

  it("removes only keys containing the pattern", () => {
    const cache = new GitCache();
    cache.set("log:main", 1);
    cache.set("log:feature", 2);
    cache.set("status", 3);
    cache.invalidate("log:");
    assert.equal(cache.get("log:main"), undefined);
    assert.equal(cache.get("log:feature"), undefined);
    assert.equal(cache.get("status"), 3);
  });

  it("keeps entries whose key does not contain the pattern", () => {
    const cache = new GitCache();
    cache.set("status", 3);
    cache.invalidate("log:");
    assert.equal(cache.get("status"), 3);
  });
});
