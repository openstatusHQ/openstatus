import { isProcedureRoot, methodName, procedureChain } from "../lib/trpc.js";

function rootIdentifier(node) {
  let current = node;
  while (current) {
    if (current.type === "CallExpression") current = current.callee;
    else if (current.type === "MemberExpression") current = current.object;
    else break;
  }
  return current?.type === "Identifier" ? current.name : null;
}

/**
 * A procedure's input is the service's schema, so tRPC, RPC and agent tools
 * validate the same shape (AGENTS.md "One resource, one shape").
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "A tRPC procedure takes a named input schema, not an inline `z.*`.",
    },
    messages: {
      inline:
        "`.input()` builds its schema inline. Take the service input schema instead (`CreateXInput` from the service's `schemas.ts`), so every layer validates the same shape.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (methodName(node) !== "input") return;
        if (!isProcedureRoot(procedureChain(node).root)) return;
        const arg = node.arguments[0];
        if (arg?.type !== "CallExpression" || rootIdentifier(arg) !== "z") {
          return;
        }
        context.report({ node: arg, messageId: "inline" });
      },
    };
  },
};
