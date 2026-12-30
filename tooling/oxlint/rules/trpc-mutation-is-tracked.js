import { methodName, procedureChain } from "../lib/trpc.js";

// The tracking middleware only runs on this builder.
const TRACKED_ROOT = "protectedProcedure";

function declaresTrack(call) {
  const meta = call.arguments[0];
  if (meta?.type !== "ObjectExpression") return false;
  return meta.properties.some(
    (p) =>
      p.type === "Property" &&
      !p.computed &&
      (p.key.name ?? p.key.value) === "track",
  );
}

/**
 * Analytics are server-side: a mutation names its event in `.meta`, or says
 * `track: false` so the gap is a decision and not an omission.
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "A protected tRPC mutation declares `.meta({ track })`, or opts out with `track: false`.",
    },
    messages: {
      untracked:
        "This mutation sends no analytics event. Add `.meta({ track: Events.CreateX })` (see `Events` in @openstatus/analytics), or `.meta({ track: false })` when it deliberately has none.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (methodName(node) !== "mutation") return;
        const { root, calls } = procedureChain(node);
        if (root !== TRACKED_ROOT) return;
        const tracked = calls.some(
          (call) => methodName(call) === "meta" && declaresTrack(call),
        );
        if (tracked) return;
        context.report({ node: node.callee.property, messageId: "untracked" });
      },
    };
  },
};
