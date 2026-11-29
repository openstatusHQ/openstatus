const STYLE_PROP = /^(?:className|classNames|style)$|ClassName$/;

/**
 * Outside a kit nothing is restyled at the call site: a recurring need is a
 * variant or a part, so the same component looks the same everywhere.
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description: "No `className` or `style` outside a kit.",
    },
    messages: {
      styled:
        "`{{name}}` restyles a component outside a kit. Use a prop or variant the component already has, wrap it in a layout primitive, or add the variant to the kit part.",
    },
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier") return;
        if (!STYLE_PROP.test(node.name.name)) return;
        context.report({
          node: node.name,
          messageId: "styled",
          data: { name: node.name.name },
        });
      },
    };
  },
};
