/** Helpers for the rules over tRPC procedure chains (`xProcedure.meta().input().mutation()`). */

/** The identifier a call chain starts from, and every call on the way. */
export function procedureChain(node) {
  const calls = [];
  let current = node;
  while (current) {
    if (current.type === "CallExpression") {
      calls.push(current);
      current = current.callee;
    } else if (current.type === "MemberExpression") {
      current = current.object;
    } else {
      break;
    }
  }
  const root = current?.type === "Identifier" ? current.name : null;
  return { root, calls };
}

/** `input`, `meta`, `mutation`, ... for a `chain.<method>(…)` call. */
export function methodName(call) {
  const callee = call.callee;
  if (callee?.type !== "MemberExpression" || callee.computed) return null;
  return callee.property?.type === "Identifier" ? callee.property.name : null;
}

export function isProcedureRoot(name) {
  return typeof name === "string" && name.endsWith('Procedure');
}
