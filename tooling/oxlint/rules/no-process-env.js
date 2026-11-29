// Set by the runtime, not by us, so there is nothing for an env file to validate.
const ALLOWED = new Set(["NODE_ENV"]);

/**
 * Each app and package reads its variables through its validated `env` file,
 * so a missing or misspelled one fails at startup and not at the call site.
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "Read environment variables through the package's env file, not `process.env`.",
    },
    messages: {
      direct:
        "`process.env{{suffix}}` is read directly. Add the variable to this package's `env.ts` (or `env.mjs`) and import `env` from there, so it is validated once at startup.",
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        if (
          node.object.type !== "Identifier" ||
          node.object.name !== "process" ||
          node.computed ||
          node.property.name !== "env"
        ) {
          return;
        }
        const parent = node.parent;
        const variable =
          parent?.type === "MemberExpression" && parent.object === node
            ? parent.computed
              ? parent.property.value
              : parent.property.name
            : undefined;
        if (typeof variable === "string" && ALLOWED.has(variable)) return;
        context.report({
          node,
          messageId: "direct",
          data: { suffix: typeof variable === "string" ? `.${variable}` : "" },
        });
      },
    };
  },
};
