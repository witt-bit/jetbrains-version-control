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
});
