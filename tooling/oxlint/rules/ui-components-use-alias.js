import { dirname, resolve } from "node:path";

/**
 * A component is imported as `@/components/...`, so the path reads the same
 * from every file and survives a move of the importer.
 */
export default {
  meta: {
    type: "suggestion",
    docs: {
      description: "Import components through `@/components/`, not `../`.",
    },
    messages: {
      relative:
        'Import this as "@/components/{{path}}" instead of a parent-relative path.',
    },
  },
  create(context) {
    const dir = dirname(context.filename);
    function check(node) {
      const source = node?.value;
      if (typeof source !== "string" || !source.startsWith("../")) return;
      const target = resolve(dir, source).replaceAll("\\", "/");
      const at = target.indexOf("/src/components/");
      if (at === -1) return;
      context.report({
        node,
        messageId: "relative",
        data: { path: target.slice(at + "/src/components/".length) },
      });
    }
    return {
      ImportDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
    };
  },
};
