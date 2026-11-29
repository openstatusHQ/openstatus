import { a } from "../components/common/thing"; // expect: ui-components-use-alias

export const lazy = () => import("../components/common/thing"); // expect: ui-components-use-alias
export const value = a;
export * from "../components/common/thing"; // expect: ui-components-use-alias
