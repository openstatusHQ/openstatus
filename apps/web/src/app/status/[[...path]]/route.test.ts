import { expect, test } from "vitest";

import { GET } from "./route";

test("answers every old directory URL with 410 and keeps it out of the index", async () => {
  const res = GET();
  expect(res.status).toBe(410);
  expect(res.headers.get("x-robots-tag")).toBe("noindex");
  expect(res.headers.get("content-type")).toContain("text/html");
  expect(res.headers.get("vary")).toContain("Accept");
  expect(await res.text()).toContain("This page has been removed");
});
