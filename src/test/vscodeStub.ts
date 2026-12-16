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
            source: `
              const stub = () => globalThis.__vscodeStub ?? {};
              export const Uri = {
                parse: (s) => ({ scheme: "data", toString: () => s, fsPath: s }),
                joinPath: (base, ...parts) => ({
                  fsPath: [base?.fsPath ?? "", ...parts].join("/"),
                  toString: () => [base?.fsPath ?? "", ...parts].join("/"),
                }),
              };
              export const ColorThemeKind = { Light: 1, Dark: 2, HighContrast: 3 };
              export const MarkdownString = class {
                constructor(value = "") { this.value = value; }
              };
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
              export const commands = new Proxy({}, {
                get: (_t, prop) => stub().commands?.[prop],
              });
              export const env = new Proxy({}, {
                get: (_t, prop) => stub().env?.[prop],
              });
              export default { Uri, window, workspace, l10n, commands };
            `,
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
