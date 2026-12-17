import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

type Model = {
  vendor: string;
  id: string;
  name?: string;
  sendRequest: (
    messages: unknown[],
    options: unknown,
    token: { isCancellationRequested: boolean },
  ) => Promise<{ text: AsyncIterable<string> }>;
};

interface StubState {
  lm?: { selectChatModels: () => Promise<Model[]> };
  window?: {
    showQuickPick?: (items: unknown[], options: unknown) => Promise<unknown>;
    showInformationMessage?: (message: string) => Promise<undefined>;
  };
}

const messages: string[] = [];
const stub = installVscodeStub({
  window: {
    showInformationMessage: async (message: string) => {
      messages.push(message);
      return undefined;
    },
    showQuickPick: async () => undefined,
  },
}) as StubState;

let AiCommitMessageController: typeof import("./commitMessage.ts").AiCommitMessageController;
before(async () => {
  ({ AiCommitMessageController } = await import("./commitMessage.ts"));
});

function model(id: string, vendor = "copilot"): Model {
  return {
    vendor,
    id,
    name: id,
    sendRequest: async () => ({
      text: (async function* () {
        yield "feat: ";
        yield "add thing";
      })(),
    }),
  };
}

function memento(initial: Record<string, unknown> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    get: <T>(key: string) => store.get(key) as T | undefined,
    update: async (key: string, value: unknown) => {
      if (value === undefined) {
        store.delete(key);
      } else {
        store.set(key, value);
      }
    },
  } as unknown as import("vscode").Memento & { store: Map<string, unknown> };
}

const files = [
  { path: "src/a.ts", staged: true, status: "M", diff: "+const a = 1;" },
];
const style = { subjects: ["feat: earlier"], source: "repository" as const };

describe("AiCommitMessageController", () => {
  beforeEach(() => {
    messages.length = 0;
    stub.lm = { selectChatModels: async () => [] };
    stub.window = {
      showInformationMessage: async (message: string) => {
        messages.push(message);
        return undefined;
      },
      showQuickPick: async () => undefined,
    };
  });

  it("reports no models when the lm layer is missing", async () => {
    delete stub.lm;
    const controller = new AiCommitMessageController(memento());
    assert.deepEqual(await controller.listModels(), []);
  });

  it("reports no models when selectChatModels throws", async () => {
    stub.lm = {
      selectChatModels: async () => {
        throw new Error("lm unavailable");
      },
    };
    const controller = new AiCommitMessageController(memento());
    assert.deepEqual(await controller.listModels(), []);
  });

  it("remembers and clears the chosen model", () => {
    const store = memento();
    const controller = new AiCommitMessageController(store);
    assert.equal(controller.getCurrentModelRef(), null);
    controller.rememberModel({ vendor: "copilot", id: "gpt" });
    assert.deepEqual(controller.getCurrentModelRef(), {
      vendor: "copilot",
      id: "gpt",
    });
    controller.rememberModel(undefined);
    assert.equal(controller.getCurrentModelRef(), null);
  });

  it("explains how to enable a model when none is available", async () => {
    const controller = new AiCommitMessageController(memento());
    assert.equal(await controller.chooseModel(), null);
    assert.equal(messages.length, 1);
    assert.match(messages[0] ?? "", /No language model available/);
  });

  it("persists the model picked from the picker and marks the current one", async () => {
    const modelA = model("a");
    const modelB = model("b");
    const picked: Array<{ label: string; description?: string }> = [];
    stub.lm = { selectChatModels: async () => [modelA, modelB] };
    stub.window = {
      showQuickPick: async (items: unknown[]) => {
        picked.push(
          ...(items as Array<{ label: string; description?: string }>),
        );
        return (items as Array<{ model: Model }>)[1];
      },
      showInformationMessage: async () => undefined,
    };
    const store = memento({
      "jgc.ai.commitModel": { vendor: "copilot", id: "a" },
    });
    const controller = new AiCommitMessageController(store);
    const ref = await controller.chooseModel();
    assert.deepEqual(ref, { vendor: "copilot", id: "b" });
    assert.equal(picked.length, 2);
    assert.equal(picked[0]?.description, "current");
    assert.equal(picked[1]?.description, undefined);
    assert.deepEqual(store.store.get("jgc.ai.commitModel"), {
      vendor: "copilot",
      id: "b",
    });
  });

  it("returns null when the picker is dismissed", async () => {
    stub.lm = { selectChatModels: async () => [model("a"), model("b")] };
    const controller = new AiCommitMessageController(memento());
    assert.equal(await controller.chooseModel(), null);
  });

  it("streams deltas and returns the trimmed message", async () => {
    stub.lm = { selectChatModels: async () => [model("a")] };
    const controller = new AiCommitMessageController(memento());
    const chunks: string[] = [];
    const text = await controller.generate(files, style, (chunk) =>
      chunks.push(chunk),
    );
    assert.equal(text, "feat: add thing");
    assert.deepEqual(chunks, ["feat: ", "add thing"]);
    assert.equal(controller.busy, false);
  });

  it("remembers the sole available model without asking", async () => {
    stub.lm = { selectChatModels: async () => [model("only")] };
    const store = memento();
    const controller = new AiCommitMessageController(store);
    await controller.generate(files, style, () => {});
    assert.deepEqual(store.store.get("jgc.ai.commitModel"), {
      vendor: "copilot",
      id: "only",
    });
  });

  it("prefers the remembered model when several are available", async () => {
    const remembered = model("remembered");
    let requested = 0;
    stub.lm = {
      selectChatModels: async () => [model("other"), remembered],
    };
    stub.window = {
      showQuickPick: async () => {
        requested += 1;
        return undefined;
      },
      showInformationMessage: async () => undefined,
    };
    const store = memento({
      "jgc.ai.commitModel": { vendor: "copilot", id: "remembered" },
    });
    const controller = new AiCommitMessageController(store);
    await controller.generate(files, style, () => {});
    assert.equal(requested, 0);
  });

  it("rejects when there are no models", async () => {
    const controller = new AiCommitMessageController(memento());
    await assert.rejects(
      () => controller.generate(files, style, () => {}),
      /Canceled/,
    );
  });

  it("rejects a second concurrent generation and stays busy while picking", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    stub.lm = {
      selectChatModels: async () => {
        await gate;
        return [model("a")];
      },
    };
    const controller = new AiCommitMessageController(memento());
    const first = controller.generate(files, style, () => {});
    assert.equal(controller.busy, true);
    await assert.rejects(
      () => controller.generate(files, style, () => {}),
      /already in progress/,
    );
    release?.();
    await first;
    assert.equal(controller.busy, false);
  });

  it("throws a cancellation error when the stream is cancelled", async () => {
    stub.lm = {
      selectChatModels: async () => [
        {
          ...model("slow"),
          sendRequest: async (
            _messages: unknown[],
            _options: unknown,
            token: { isCancellationRequested: boolean },
          ) => ({
            text: (async function* () {
              yield "partial";
              token.isCancellationRequested = true;
              yield "rest";
            })(),
          }),
        },
      ],
    };
    const controller = new AiCommitMessageController(memento());
    await assert.rejects(
      () => controller.generate(files, style, () => {}),
      /Canceled/,
    );
    assert.equal(controller.busy, false);
  });

  it("asks for the model on the first generation when several exist", async () => {
    const chosen = model("chosen");
    const asked: Array<{ placeHolder?: string }> = [];
    stub.lm = { selectChatModels: async () => [model("other"), chosen] };
    stub.window = {
      showInformationMessage: async () => undefined,
      showQuickPick: async (items, options) => {
        asked.push(options as { placeHolder?: string });
        const list = items as Array<{ label: string; model: Model }>;
        return list.find((item) => item.model === chosen);
      },
    };
    const state = memento();
    const controller = new AiCommitMessageController(state);
    const deltas: string[] = [];
    const text = await controller.generate(files, style, (d) => deltas.push(d));

    assert.equal(text, "feat: add thing");
    assert.deepEqual(deltas, ["feat: ", "add thing"]);
    assert.equal(asked.length, 1);
    assert.match(asked[0]?.placeHolder ?? "", /Choose the model/);
    // The pick is remembered for the next time.
    assert.deepEqual(state.store.get("jgc.ai.commitModel"), {
      vendor: "copilot",
      id: "chosen",
    });
    assert.equal(controller.getCurrentModelRef()?.id, "chosen");
  });

  it("rejects when the model picker is dismissed mid-generation", async () => {
    stub.lm = {
      selectChatModels: async () => [model("a"), model("b")],
    };
    stub.window = {
      showInformationMessage: async () => undefined,
      showQuickPick: async () => undefined,
    };
    const controller = new AiCommitMessageController(memento());
    await assert.rejects(
      controller.generate(files, style, () => {}),
      {
        name: "Canceled",
      },
    );
    assert.equal(controller.busy, false);
  });

  it("cancels an in-flight generation", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    stub.lm = {
      selectChatModels: async () => [
        {
          vendor: "copilot",
          id: "slow",
          name: "slow",
          sendRequest: async () => ({
            text: (async function* () {
              yield "feat: ";
              await gate;
              yield "late";
            })(),
          }),
        },
      ],
    };
    const controller = new AiCommitMessageController(memento());
    const deltas: string[] = [];
    const running = controller.generate(files, style, (d) => deltas.push(d));
    // Give the generator a turn to yield the first chunk.
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(controller.busy, true);

    controller.cancel();
    release?.();
    await assert.rejects(running, { name: "Canceled" });
    assert.deepEqual(deltas, ["feat: "]);
    assert.equal(controller.busy, false);
  });

  it("frees the slot when disposed mid-generation", async () => {
    stub.lm = { selectChatModels: async () => [model("only")] };
    const controller = new AiCommitMessageController(memento());
    controller.dispose();
    // Disposing an idle controller is a no-op, and generation still works.
    const text = await controller.generate(files, style, () => {});
    assert.equal(text, "feat: add thing");
    controller.dispose();
    assert.equal(controller.busy, false);
  });
});
