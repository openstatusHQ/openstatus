import { dirname, resolve } from "node:path";

const SRC = "/src/";

/**
 * Inside an app, a file under `src` is imported as `@/...`, so the path reads
 * the same from every file and survives a move of the importer.
 */
export default {
  meta: {
    type: "suggestion",
    docs: {
      description: "Import from `src` through `@/`, not `../`.",
    },
    messages: {
      relative:
        'Import this as "@/{{path}}" instead of a parent-relative path.',
    },
  },
  create(context) {
    const filename = context.filename.replaceAll("\\", "/");
    const at = filename.indexOf(SRC);
    if (at === -1) return {};
    const root = filename.slice(0, at + SRC.length);
    const dir = dirname(filename);
    function check(node) {
      const source = node?.value;
      if (typeof source !== "string" || !source.startsWith("../")) return;
      const target = resolve(dir, source).replaceAll("\\", "/");
      if (!target.startsWith(root)) return;
      context.report({
        node,
        messageId: "relative",
        data: { path: target.slice(root.length) },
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
