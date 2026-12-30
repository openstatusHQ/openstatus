import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";

import type { AppRouter } from "./src/root";

export { createTRPCContext, createInnerTRPCContext } from "./src/trpc";

// TODO: Maybe just export `createAction` instead of the whole `trpc` object?
export { t } from "./src/trpc";

export type { AppRouter } from "./src/root";
export { appRouter } from "./src/root";
export type { OnCallMobileAppRouter } from "./src/oncall-mobile";
export { onCallMobileAppRouter } from "./src/oncall-mobile";

/**
 * Inference helpers for input types
 * @example type HelloInput = RouterInputs['example']['hello']
 **/
export type RouterInputs = inferRouterInputs<AppRouter>;

/**
 * Inference helpers for output types
 * @example type HelloOutput = RouterOutputs['example']['hello']
 **/
export type RouterOutputs = inferRouterOutputs<AppRouter>;
