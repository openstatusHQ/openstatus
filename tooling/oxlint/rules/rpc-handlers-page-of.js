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
    const report = (node, field) =>
      context.report({ node, messageId: "inline", data: { field } });
    const isReq = (node) => node?.type === "Identifier" && node.name === "req";
    return {
      // `req.limit` and `req["limit"]`
      MemberExpression(node) {
        if (!isReq(node.object)) return;
        const field = node.computed ? node.property.value : node.property.name;
        if (PAGE_FIELDS.has(field)) report(node, field);
      },
      // `const { limit } = req`
      VariableDeclarator(node) {
        if (!isReq(node.init) || node.id.type !== "ObjectPattern") return;
        for (const property of node.id.properties) {
          if (property.type !== "Property" || property.computed) continue;
          const field = property.key.name ?? property.key.value;
          if (PAGE_FIELDS.has(field)) report(property, field);
        }
      },
    };
  },
};
