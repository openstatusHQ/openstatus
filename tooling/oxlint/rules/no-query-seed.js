/**
 * A route hands server data to the client through the query cache: prefetch
 * it and wrap the tree in `HydrateClient`. Seeding a query from a prop
 * (`initialData`, `getQueryData`) passes the same data a second way.
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "A route must not seed a query with `initialData` or read the server cache with `getQueryData`.",
    },
    messages: {
      initialData:
        "`initialData` seeds a query from a prop. Prefetch the query in the page or layout (`queryClient.prefetchQuery`, `fetchQueryOrNotFound`) inside `HydrateClient` and read it with `useQuery`.",
      getQueryData:
        "`getQueryData` reads the cache to pass data down as a prop. Prefetch the query inside `HydrateClient` and let the client component read it with `useQuery`. A cache read for an optimistic update belongs in `components/`.",
    },
  },
  create(context) {
    return {
      Property(node) {
        if (
          !node.computed &&
          (node.key?.name ?? node.key?.value) === "initialData"
        ) {
          context.report({ node: node.key, messageId: "initialData" });
        }
      },
      CallExpression(node) {
        const callee = node.callee;
        if (
          callee?.type === "MemberExpression" &&
          !callee.computed &&
          callee.property?.type === "Identifier" &&
          callee.property.name === "getQueryData"
        ) {
          context.report({ node: callee.property, messageId: "getQueryData" });
        }
      },
    };
  },
};
