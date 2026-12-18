import { registerHooks } from "node:module";

/**
 * Loads the `vscode` module as a controllable stub so extension-host modules
 * can be exercised under `node --test`.
 *
 * `vscode` does not exist outside the extension host, and importing a module
 * that touches it at import time would fail. A resolve hook redirects the
 * specifier to a module whose exports read `globalThis.__vscodeStub`, which the
 * test fills in before importing the module under test:
 *
 * ```ts
 * const stub = installVscodeStub({ window: { activeColorTheme: ... } });
 * const { readStateColor } = await import("./palette.ts");
 * ```
 */
let installed = false;

const STUB_SOURCE = `
  const stub = () => globalThis.__vscodeStub ?? {};

  export const Uri = {
    parse: (s) => ({ scheme: "data", toString: () => s, fsPath: s }),
    file: (s) => ({ scheme: "file", fsPath: s, path: s, toString: () => "file://" + s }),
    joinPath: (base, ...parts) => {
      const fsPath = [base?.fsPath ?? "", ...parts].join("/");
      return { scheme: "file", fsPath, path: fsPath, toString: () => "file://" + fsPath };
    },
  };

  export const ColorThemeKind = { Light: 1, Dark: 2, HighContrast: 3 };
  export const ConfigurationTarget = { Global: 1, Workspace: 2, WorkspaceFolder: 3 };
  export const StatusBarAlignment = { Left: 1, Right: 2 };
  export const ProgressLocation = { SourceControl: 1, Window: 10, Notification: 15 };
  export const ViewColumn = { Active: -1, Beside: -2, One: 1, Two: 2 };
  export const TreeItemCollapsibleState = { None: 0, Collapsed: 1, Expanded: 2 };
  export const CommentMode = { Editing: 0, Preview: 1 };
  export const CommentThreadCollapsibleState = { Collapsed: 0, Expanded: 1 };
  export const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 };

  export class Disposable {
    constructor(callOnDispose) {
      this.disposed = false;
      this.callOnDispose = callOnDispose;
    }
    dispose() {
      if (!this.disposed) {
        this.disposed = true;
        this.callOnDispose?.();
      }
    }
    static from(...disposables) {
      return new Disposable(() => {
        for (const d of disposables) d?.dispose?.();
      });
    }
  }

  export const FileSystemError = {
    NoPermissions: (message) => new Error(message ?? "NoPermissions"),
    FileNotFound: (message) => new Error(message ?? "FileNotFound"),
  };

  export const TabInputTextDiff = class {
    constructor(original, modified) {
      this.original = original;
      this.modified = modified;
    }
  };

  export const MarkdownString = class {
    constructor(value = "") { this.value = value; }
  };

  export const Hover = class {
    constructor(contents, range) {
      this.contents = contents;
      this.range = range;
    }
  };

  export const ThemeColor = class {
    constructor(id) { this.id = id; }
  };

  export const ThemeIcon = class {
    constructor(id) { this.id = id; }
  };

  export const TreeItem = class {
    constructor(label, collapsibleState) {
      this.label = label;
      this.collapsibleState = collapsibleState;
    }
  };

  export const DataTransferItem = class {
    constructor(value) { this.value = value; }
  };

  export const Position = class {
    constructor(line, character) {
      this.line = line;
      this.character = character;
    }
  };

  export const Range = class {
    constructor(a, b, c, d) {
      if (typeof a === "number") {
        this.start = new Position(a, b);
        this.end = new Position(c, d);
      } else {
        this.start = a;
        this.end = b;
      }
    }
  };

  export const Selection = class {
    constructor(a, b, c, d) {
      if (typeof a === "number") {
        this.anchor = new Position(a, b);
        this.active = new Position(c, d);
      } else {
        this.anchor = a;
        this.active = b;
      }
    }
  };

  export const TextEditorRevealType = { Default: 0, InCenter: 1, InCenterIfOutsideViewport: 2, AtTop: 3 };

  export const TextEditorSelectionChangeKind = { Keyboard: 1, Mouse: 2, Command: 3 };

  export const WorkspaceEdit = class {
    constructor() { this.edits = []; }
    replace(uri, range, newText) {
      this.edits.push({ uri, range, newText });
    }
  };

  export const EventEmitter = class {
    constructor() { this.listeners = new Set(); }
    get event() {
      return (listener) => {
        this.listeners.add(listener);
        return { dispose: () => this.listeners.delete(listener) };
      };
    }
    fire(value) {
      for (const listener of [...this.listeners]) listener(value);
    }
    dispose() {
      this.listeners.clear();
    }
  };

  export const RelativePattern = class {
    constructor(base, pattern) {
      this.base = base;
      this.pattern = pattern;
    }
  };

  export const CancellationError = class extends Error {
    constructor() {
      super("Canceled");
      this.name = "Canceled";
    }
  };

  export const CancellationTokenSource = class {
    constructor() {
      this.token = { isCancellationRequested: false };
      this.disposed = false;
    }
    cancel() {
      this.token.isCancellationRequested = true;
    }
    dispose() {
      this.disposed = true;
    }
  };

  export const LanguageModelChatMessage = {
    User: (content) => ({ role: "user", content }),
    Assistant: (content) => ({ role: "assistant", content }),
  };

  export const lm = new Proxy({}, {
    get: (_t, prop) => stub().lm?.[prop],
  });

  export const window = new Proxy({}, {
    get: (_t, prop) => stub().window?.[prop],
  });
  export const workspace = new Proxy({}, {
    get: (_t, prop) => stub().workspace?.[prop],
  });
  export const l10n = {
    t: (message, ...args) => {
      let text = stub().l10n?.t?.(message) ?? message;
      args.forEach((value, index) => {
        text = text.replaceAll("{" + index + "}", String(value));
      });
      return text;
    },
  };
  export const languages = new Proxy({}, {
    get: (_t, prop) => stub().languages?.[prop],
  });
  export const comments = new Proxy({}, {
    get: (_t, prop) => stub().comments?.[prop],
  });
  export const commands = new Proxy({}, {
    get: (_t, prop) => stub().commands?.[prop],
  });
  export const env = new Proxy({}, {
    get: (_t, prop) => stub().env?.[prop],
  });
  export const extensions = new Proxy({}, {
    get: (_t, prop) => stub().extensions?.[prop],
  });
  export default {
    Uri,
    window,
    workspace,
    l10n,
    commands,
    languages,
    comments,
    env,
    extensions,
    lm,
    CancellationError,
    CancellationTokenSource,
    LanguageModelChatMessage,
    ColorThemeKind,
    ConfigurationTarget,
    StatusBarAlignment,
    ProgressLocation,
    ViewColumn,
    TreeItemCollapsibleState,
    CommentMode,
    CommentThreadCollapsibleState,
    FileType,
    Disposable,
    FileSystemError,
    TabInputTextDiff,
    MarkdownString,
    Hover,
    ThemeColor,
    ThemeIcon,
    TreeItem,
    DataTransferItem,
    Range,
    Position,
    Selection,
    TextEditorRevealType,
    TextEditorSelectionChangeKind,
    WorkspaceEdit,
    EventEmitter,
    RelativePattern,
  };
`;

export function installVscodeStub(
  initial: Record<string, unknown> = {},
): Record<string, unknown> {
  (globalThis as Record<string, unknown>).__vscodeStub = { ...initial };
  if (!installed) {
    installed = true;
    registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier === "vscode") {
          return {
            url: "data:text/javascript,export default {};",
            shortCircuit: true,
          };
        }
        return nextResolve(specifier, context);
      },
      load(url, context, nextLoad) {
        if (url === "data:text/javascript,export default {};") {
          return {
            format: "module",
            shortCircuit: true,
            source: STUB_SOURCE,
          };
        }
        return nextLoad(url, context);
      },
    });
  }
  return (globalThis as Record<string, unknown>).__vscodeStub as Record<
    string,
    unknown
  >;
}
