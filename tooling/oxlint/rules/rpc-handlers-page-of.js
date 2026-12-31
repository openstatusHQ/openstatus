const PAGE_FIELDS = new Set(["limit", "offset"]);

/**
 * Every `List*` handler pages the same way, so the default page size and the
 * meaning of an absent `limit` or `offset` live in one helper.
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "RPC handlers read a request's limit and offset through pageOf(req), never inline.",
    },
    messages: {
      inline:
        "`req.{{field}}` read inline drifts from the other list methods. Use `pageOf(req)` from the RPC adapter: `const { limit, offset } = pageOf(req)`.",
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        if (node.computed || node.object.type !== "Identifier") return;
        if (node.object.name !== "req") return;
        const field = node.property.name;
        if (!PAGE_FIELDS.has(field)) return;
        context.report({ node, messageId: "inline", data: { field } });
      },
    };
  },
};
