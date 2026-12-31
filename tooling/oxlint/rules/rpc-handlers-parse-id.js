const ID_NAME = /^(?:id|\w*Ids?)$/;

const isReq = (node) => node?.type === "Identifier" && node.name === "req";

/** `req.id`, `req.monitorId`, or a variable named like one. */
function isId(node) {
  if (node?.type === "Identifier") return ID_NAME.test(node.name);
  return (
    node?.type === "MemberExpression" &&
    !node.computed &&
    isReq(node.object) &&
    ID_NAME.test(node.property.name)
  );
}

/**
 * An id is a decimal string on the wire. `Number("")` is 0, `Number("1e3")`
 * is 1000 and `Number("0x10")` is 16: each names another row.
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "RPC handlers turn an id string into a number with parseId, never Number or parseInt.",
    },
    messages: {
      loose:
        '`{{call}}` accepts "", "1e3" and "0x10" as ids of other rows. Use `parseId` from the RPC `parse.ts`, which takes decimal digits only.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = node.callee;
        // `Number(req.id)`, `parseInt(id)`
        const converts =
          callee.type === "Identifier"
            ? callee.name === "Number" || callee.name === "parseInt"
            : // `Number.parseInt(id)`
              callee.type === "MemberExpression" &&
              !callee.computed &&
              callee.object.name === "Number" &&
              callee.property.name === "parseInt";
        if (converts && isId(node.arguments[0])) {
          context.report({
            node,
            messageId: "loose",
            data: {
              call: callee.name ? `${callee.name}(…)` : "Number.parseInt(…)",
            },
          });
        }
        // `req.monitorIds.map(Number)`
        if (
          callee.type === "MemberExpression" &&
          !callee.computed &&
          callee.property.name === "map" &&
          isId(callee.object) &&
          node.arguments[0]?.type === "Identifier" &&
          node.arguments[0].name === "Number"
        ) {
          context.report({
            node,
            messageId: "loose",
            data: { call: ".map(Number)" },
          });
        }
      },
    };
  },
};
