import { calleeName } from "../lib/ast.js";

const isLowercase = (name) => /^[a-z]/.test(name);

/**
 * Feature and route files compose components. Raw tags live in kits, where a
 * repeated visual becomes a named part once (docs/DESIGN.md "Where things live").
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "No raw HTML tag outside a kit; compose kit parts and layout primitives.",
    },
    messages: {
      raw: "`<{{name}}>` is a raw tag outside a kit. Compose the parts in `components/content`, `components/common` and @openstatus/ui; `Stack`, `Grid` and `Text` cover layout. Only a visual no part has is a new kit part, and that part needs a fixture in `src/fixtures` (`pnpm check:ratchet` holds it).",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        const name = node.name;
        if (name.type === "JSXIdentifier" && isLowercase(name.name)) {
          context.report({
            node: name,
            messageId: "raw",
            data: { name: name.name },
          });
        }
        // `<motion.div>` renders a raw tag under another name.
        if (
          name.type === "JSXMemberExpression" &&
          isLowercase(name.property.name)
        ) {
          context.report({
            node: name,
            messageId: "raw",
            data: { name: `${name.object.name ?? "…"}.${name.property.name}` },
          });
        }
      },
      CallExpression(node) {
        if (calleeName(node) !== "createElement") return;
        const tag = node.arguments[0];
        if (tag?.type !== "Literal" || typeof tag.value !== "string") return;
        context.report({
          node: tag,
          messageId: "raw",
          data: { name: tag.value },
        });
      },
    };
  },
};
