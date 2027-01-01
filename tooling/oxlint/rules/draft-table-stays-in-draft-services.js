const SOURCES = new Set([
  "@openstatus/db/src/schema",
  "@openstatus/db/src/schema/drafts",
  "@openstatus/db/src/schema/drafts/draft",
]);
const OWNERS = ["packages/services/src/draft/", "packages/db/"];
const TEST_FILE = /(\/__tests__\/|\.test\.tsx?$)/;

/**
 * A draft is a stored request, not a row of the entity it will create. A
 * reader that joins the `draft` table can start showing unpublished text, so
 * only the draft verbs touch it (docs/DRAFTS.md). Path-aware in the rule
 * itself: the import is the same string everywhere.
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "Only packages/services/src/draft may import the `draft` table.",
    },
    messages: {
      draftTable:
        "Only `packages/services/src/draft` reads or writes the `draft` table. Call a draft verb from `@openstatus/services/draft` (listDrafts, getDraft, …) instead; `import type` is fine. See docs/DRAFTS.md.",
    },
  },
  create(context) {
    const filename = (
      context.filename ??
      context.getFilename?.() ??
      ""
    ).replaceAll("\\", "/");
    if (OWNERS.some((owner) => filename.includes(owner))) return {};
    if (TEST_FILE.test(filename)) return {};
    return {
      ImportDeclaration(node) {
        if (!SOURCES.has(node.source?.value)) return;
        if (node.importKind === "type") return;
        for (const specifier of node.specifiers) {
          if (specifier.type !== "ImportSpecifier") continue;
          if (specifier.importKind === "type") continue;
          if (specifier.imported?.name !== "draft") continue;
          context.report({ node: specifier, messageId: "draftTable" });
        }
      },
    };
  },
};
