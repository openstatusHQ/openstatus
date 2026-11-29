const HELPERS = new Set(["class-variance-authority", "clsx", "tailwind-merge"]);
const UTILS = /(?:^|\/)lib\/utils$/;

/**
 * A file that may not pass `className` has no class string to merge, so an
 * import of `cn` or `cva` there is a workaround in progress.
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description: "No `cn` / `cva` outside a kit.",
    },
    messages: {
      helper:
        "`{{name}}` builds class strings, which belong in a kit. Move the styled markup into a kit part and pass it a prop.",
    },
  },
  create(context) {
    return {
      ImportDeclaration(node) {
        if (node.importKind === "type") return;
        const source = node.source.value;
        if (HELPERS.has(source)) {
          context.report({ node, messageId: "helper", data: { name: source } });
          return;
        }
        if (!UTILS.test(source)) return;
        for (const specifier of node.specifiers) {
          if (specifier.imported?.name !== "cn") continue;
          context.report({
            node: specifier,
            messageId: "helper",
            data: { name: "cn" },
          });
        }
      },
    };
  },
};
