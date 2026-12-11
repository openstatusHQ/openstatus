// Hidden probe. Dropped into packages/api/src/router after the agent finished.
import { expect, test } from "vitest";

import { monitorTagRouter } from "./monitorTag";

const procedures = (monitorTagRouter as any)._def.procedures as Record<
  string,
  any
>;

test("procedures", () => {
  for (const name of ["create", "update", "delete", "syncTags", "list"])
    expect(procedures[name], name).toBeDefined();
});

test("tracked", () => {
  for (const name of ["create", "update", "delete"]) {
    const track = procedures[name]?._def?.meta?.track;
    expect(track, name).toBeTruthy();
    expect(typeof track?.name, name).toBe("string");
  }
});

test("event names match the convention", () => {
  const want: Record<string, string> = {
    create: "monitor_tag_created",
    update: "monitor_tag_updated",
    delete: "monitor_tag_deleted",
  };
  for (const [name, event] of Object.entries(want))
    expect(procedures[name]?._def?.meta?.track?.name, name).toBe(event);
});
