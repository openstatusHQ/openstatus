import { calleeName } from "../lib/ast.js";

const DRIFT = /^(?:new|save|upsert|set|clear)(?=[A-Z]|$)/;

/**
 * Create and update are separate at every layer, and named the same at every
 * layer (AGENTS.md "One resource, one shape").
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "tRPC procedures are `list`, `get`, `create`, `update`, `delete`, or a verb for a real state change.",
    },
    messages: {
      drift:
        "`{{name}}` is not a procedure name. Use `create` for a new row and `update` for an existing one; a verb that does both (`save`, `upsert`, `set`) and its mirror (`clear`) split into those two. Other verbs are for real state changes (`resolve`, `acknowledge`).",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (calleeName(node) !== "createTRPCRouter") return;
        const routes = node.arguments[0];
        if (routes?.type !== "ObjectExpression") return;
        for (const property of routes.properties) {
          if (property.type !== "Property" || property.computed) continue;
          const name =
            property.key.type === "Identifier"
              ? property.key.name
              : property.key.value;
          if (typeof name !== "string" || !DRIFT.test(name)) continue;
          context.report({
            node: property.key,
            messageId: "drift",
            data: { name },
          });
        }
      },
    };
  },
};
