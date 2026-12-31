import { calleeName } from "../lib/ast.js";

const FOREIGN_PAGING_KEYS = new Set([
  "cursor",
  "nextCursor",
  "prevCursor",
  "offset",
  "nextOffset",
  "hasMore",
  "pageToken",
  "nextPageToken",
]);

/**
 * A shipped tool schema cannot change, so every list tool pages one way:
 * `page` and `perPage` in, a `pagination` object out.
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "Agent tool schemas page with page/perPage and a pagination object, never a cursor or an offset.",
    },
    messages: {
      foreign:
        "`{{key}}` in a tool schema is another way to page. Take `page` and `perPage`, and return `pagination` with `page`, `perPage`, `totalSize` and `totalPages`, as `list_notifications` does.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const name = calleeName(node);
        if (name !== "object" && name !== "extend") return;
        const shape = node.arguments[0];
        if (shape?.type !== "ObjectExpression") return;
        for (const property of shape.properties) {
          if (property.type !== "Property" || property.computed) continue;
          const key =
            property.key.type === "Identifier"
              ? property.key.name
              : property.key.value;
          if (!FOREIGN_PAGING_KEYS.has(key)) continue;
          context.report({
            node: property.key,
            messageId: "foreign",
            data: { key },
          });
        }
      },
    };
  },
};
