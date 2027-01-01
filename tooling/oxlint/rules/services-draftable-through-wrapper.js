/**
 * The exports of `packages/services/src/draft/registry.ts`. `pnpm
 * check:drafts` holds this list to the registry.
 */
export const DRAFTABLE_EXPORTS = [
  "createStatusReport",
  "addStatusReportUpdate",
  "resolveStatusReport",
  "updateStatusReport",
  "createMaintenance",
  "addMaintenanceUpdate",
  "updateMaintenance",
];

const NAMES = new Set(DRAFTABLE_EXPORTS);
// A file inside a folder that holds draftable verbs: `../status-report/create`.
// The folder itself (`../status-report`) re-exports the wrapper and is fine.
const VERB_MODULE = /(^|\/)(status-report|maintenance)\/[\w-]+$/;
const SERVICES = "packages/services/src/";
const REGISTRY = "packages/services/src/draft/registry.ts";
const TEST_FILE = /(\/__tests__\/|\.test\.tsx?$)/;

/**
 * A draftable verb imported from its own file skips the `draftable()`
 * wrapper, where the scope rule and the agent rule live: a `draft`
 * credential is refused there (the verb requires `write`) and an agent turn
 * would publish. Adapters cannot reach the
 * file (the package exports the folder only); this keeps the rest of the
 * services package from doing it.
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "A draftable verb is imported through its draftable() export only.",
    },
    messages: {
      bypass:
        "`{{name}}` is draftable: import it from its folder (`../status-report`, `../maintenance`) or `../draft/registry`, which export the `draftable()` wrapper. Its own file runs the verb directly and skips the draft rules. See docs/DRAFTS.md.",
    },
  },
  create(context) {
    const filename = (
      context.filename ??
      context.getFilename?.() ??
      ""
    ).replaceAll("\\", "/");
    if (!filename.includes(SERVICES)) return {};
    if (filename.endsWith(REGISTRY) || TEST_FILE.test(filename)) return {};

    const check = (node, importedOf) => {
      const source = node.source?.value;
      if (typeof source !== "string") return;
      // a verb's own folder builds on its siblings (resolve → add-update)
      if (source.startsWith("./") || !VERB_MODULE.test(source)) return;
      if (node.importKind === "type" || node.exportKind === "type") return;
      for (const specifier of node.specifiers ?? []) {
        if (specifier.importKind === "type" || specifier.exportKind === "type")
          continue;
        const name = importedOf(specifier);
        if (!NAMES.has(name)) continue;
        context.report({
          node: specifier,
          messageId: "bypass",
          data: { name },
        });
      }
    };

    return {
      ImportDeclaration(node) {
        check(node, (s) =>
          s.type === "ImportSpecifier" ? s.imported?.name : undefined,
        );
      },
      ExportNamedDeclaration(node) {
        check(node, (s) => s.local?.name);
      },
    };
  },
};
