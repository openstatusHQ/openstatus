import { a } from "../components/common/thing"; // expect: use-src-alias

export const lazy = () => import("../components/common/thing"); // expect: use-src-alias
export const value = a;
export * from "../components/common/thing"; // expect: use-src-alias
import { b } from "../lib/thing"; // expect: use-src-alias

export const other = b;
