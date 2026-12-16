import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MessageRouter } from "./messageRouter.ts";
import { ErrorCode, type RequestMessage } from "./protocol.ts";

/** Minimal stand-in for the parts of vscode.Webview the router touches. */
function fakeWebview() {
  const posted: unknown[] = [];
  let receiver: ((msg: unknown) => void) | undefined;
  return {
    posted,
    webview: {
      onDidReceiveMessage: (cb: (msg: unknown) => void) => {
        receiver = cb;
        return { dispose: () => {} };
      },
      postMessage: (msg: unknown) => {
        posted.push(msg);
        return Promise.resolve(true);
      },
    } as unknown as Parameters<MessageRouter["registerWebview"]>[0],
    send(msg: RequestMessage) {
      receiver?.(msg);
    },
  };
}

const request = (
  id: string,
  command: string,
  params: Record<string, unknown> = {},
): RequestMessage =>
  ({ type: "request", id, command, params }) as RequestMessage;

/** Let the router's async handler settle before asserting on the response. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("MessageRouter", () => {
  it("runs a registered handler and replies with its data", async () => {
    const router = new MessageRouter();
    router.handle("echo", async (params) => ({ got: params.value }));
    const client = fakeWebview();
    router.registerWebview(client.webview);

    client.send(request("1", "echo", { value: "hi" }));
    await tick();

    assert.deepEqual(client.posted, [
      {
        type: "response",
        id: "1",
        success: true,
        data: { got: "hi" },
        error: undefined,
      },
    ]);
  });

  it("replies with an error when the handler throws", async () => {
    const router = new MessageRouter();
    router.handle("boom", async () => {
      throw new Error("nope");
    });
    const client = fakeWebview();
    router.registerWebview(client.webview);

    client.send(request("2", "boom"));
    await tick();

    assert.deepEqual(client.posted, [
      {
        type: "response",
        id: "2",
        success: false,
        data: undefined,
        error: { code: ErrorCode.UNKNOWN, message: "nope" },
      },
    ]);
  });

  it("stringifies a non-Error throw", async () => {
    const router = new MessageRouter();
    router.handle("boom", async () => {
      throw "plain string";
    });
    const client = fakeWebview();
    router.registerWebview(client.webview);

    client.send(request("3", "boom"));
    await tick();

    const response = client.posted[0] as { error: { message: string } };
    assert.equal(response.error.message, "plain string");
  });

  it("rejects an unknown command with UNKNOWN", async () => {
    const router = new MessageRouter();
    const client = fakeWebview();
    router.registerWebview(client.webview);

    client.send(request("4", "doesNotExist"));
    await tick();

    const response = client.posted[0] as {
      success: boolean;
      error: { code: string; message: string };
    };
    assert.equal(response.success, false);
    assert.equal(response.error.code, ErrorCode.UNKNOWN);
    assert.match(response.error.message, /Unknown command: doesNotExist/);
  });

  it("ignores messages that are not requests", async () => {
    const router = new MessageRouter();
    const client = fakeWebview();
    router.registerWebview(client.webview);

    client.send({ type: "event" } as unknown as RequestMessage);
    await tick();

    assert.equal(client.posted.length, 0);
  });

  it("delivers broadcasts to every registered webview", () => {
    const router = new MessageRouter();
    const a = fakeWebview();
    const b = fakeWebview();
    router.registerWebview(a.webview);
    router.registerWebview(b.webview);

    router.broadcastEvent("gitStateChanged", { branch: "main" });

    assert.deepEqual(a.posted, [
      { type: "event", event: "gitStateChanged", data: { branch: "main" } },
    ]);
    assert.deepEqual(b.posted, [
      { type: "event", event: "gitStateChanged", data: { branch: "main" } },
    ]);
  });

  it("notifies host-side broadcast listeners", () => {
    const router = new MessageRouter();
    const seen: Array<[string, unknown]> = [];
    const sub = router.onBroadcast((event, data) => {
      seen.push([event, data]);
    });

    router.broadcastEvent("themeChanged", { kind: "dark" });
    assert.deepEqual(seen, [["themeChanged", { kind: "dark" }]]);

    sub.dispose();
    router.broadcastEvent("themeChanged", { kind: "light" });
    assert.equal(seen.length, 1);
  });

  it("stops delivering to a webview after its registration is disposed", () => {
    const router = new MessageRouter();
    const client = fakeWebview();
    const registration = router.registerWebview(client.webview);

    router.broadcastEvent("gitStateChanged", 1);
    registration.dispose();
    router.broadcastEvent("gitStateChanged", 2);

    assert.equal(client.posted.length, 1);
  });

  it("a later handler for the same command replaces the earlier one", async () => {
    const router = new MessageRouter();
    router.handle("cmd", async () => "first");
    router.handle("cmd", async () => "second");
    const client = fakeWebview();
    router.registerWebview(client.webview);

    client.send(request("5", "cmd"));
    await tick();

    const response = client.posted[0] as { data: unknown };
    assert.equal(response.data, "second");
  });
});
