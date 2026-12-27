import {
  applySuggestion,
  filterSuggestions,
  findOpenToken,
} from "@openstatus/ui/lib/variable-suggestions";
import { describe, expect, it } from "vitest";

import { variableSuggestions } from "./environment-variable-suggestions";
import { MASK } from "./mask";

// The ui package has no test runner, so its pure token logic is covered here.
describe("findOpenToken", () => {
  it("opens as soon as {{ is typed", () => {
    expect(findOpenToken("https://{{", 10)).toEqual({ start: 8, query: "" });
  });

  it("carries the partial key", () => {
    expect(findOpenToken("Bearer {{TOK", 12)).toEqual({
      start: 7,
      query: "TOK",
    });
  });

  it("is closed by a space after {{, which a placeholder cannot hold", () => {
    expect(findOpenToken("Bearer {{ ", 10)).toBeNull();
    expect(findOpenToken("Bearer {{ TOK", 13)).toBeNull();
  });

  it("reads only the text before the caret", () => {
    expect(findOpenToken("{{API_KEY}}", 5)).toEqual({ start: 0, query: "API" });
  });

  it("is closed once }} is typed", () => {
    expect(findOpenToken("{{API_KEY}}", 11)).toBeNull();
    expect(findOpenToken("{{API_KEY}", 10)).toBeNull();
  });

  it("is closed by a character a key cannot hold", () => {
    expect(findOpenToken("{{API-", 6)).toBeNull();
    expect(findOpenToken("{{API KEY", 9)).toBeNull();
    expect(findOpenToken("{{\n", 3)).toBeNull();
  });

  it("is null without a trigger", () => {
    expect(findOpenToken("https://example.com", 19)).toBeNull();
    expect(findOpenToken("{", 1)).toBeNull();
  });

  it("uses the last trigger before the caret", () => {
    expect(findOpenToken("{{A}}/{{B", 9)).toEqual({ start: 6, query: "B" });
  });

  it("takes another trigger", () => {
    expect(findOpenToken("${FO", 4, "${")).toEqual({ start: 0, query: "FO" });
  });
});

describe("filterSuggestions", () => {
  const items = [
    { key: "API_TOKEN" },
    { key: "BASE_URL" },
    { key: "TOKEN" },
    { key: "token_v2" },
  ];

  it("lists everything for an empty query", () => {
    expect(filterSuggestions(items, "")).toEqual(items);
  });

  it("matches case-insensitively, prefix matches first", () => {
    expect(filterSuggestions(items, "tok").map((i) => i.key)).toEqual([
      "TOKEN",
      "token_v2",
      "API_TOKEN",
    ]);
  });

  it("is empty when nothing matches", () => {
    expect(filterSuggestions(items, "nope")).toEqual([]);
  });
});

describe("applySuggestion", () => {
  it("closes the token and puts the caret after it", () => {
    expect(
      applySuggestion(
        "https://{{BA/health",
        { start: 8, query: "BA" },
        12,
        "BASE",
      ),
    ).toEqual({
      from: 8,
      to: 12,
      insert: "{{BASE}}",
      value: "https://{{BASE}}/health",
      caret: 16,
    });
  });

  it("does not duplicate a closing after the caret", () => {
    const edit = applySuggestion("{{}}", { start: 0, query: "" }, 2, "TOKEN");
    expect(edit.value).toBe("{{TOKEN}}");
    expect(edit.caret).toBe(9);
  });

  it("replaces the rest of the key and the closing after it", () => {
    const edit = applySuggestion(
      "x {{AP_OLD}} y",
      { start: 2, query: "AP" },
      6,
      "API_KEY",
    );
    expect(edit.value).toBe("x {{API_KEY}} y");
    expect(edit.caret).toBe(13);
  });

  it("leaves a closing that a space separates from the key", () => {
    const edit = applySuggestion(
      "x {{AP }} y",
      { start: 2, query: "AP" },
      6,
      "API_KEY",
    );
    expect(edit.value).toBe("x {{API_KEY}} }} y");
  });

  it("keeps a closing that belongs to a later token", () => {
    const edit = applySuggestion(
      "{{A /{{B}}",
      { start: 0, query: "A" },
      3,
      "ALPHA",
    );
    expect(edit.value).toBe("{{ALPHA}} /{{B}}");
  });
});

describe("variableSuggestions", () => {
  it("is empty while loading", () => {
    expect(variableSuggestions(undefined)).toEqual([]);
  });

  it("sorts by key and masks the value as the table does", () => {
    expect(
      variableSuggestions([
        { key: "TOKEN", value: "secret" },
        {
          key: "BASE_URL",
          value: "https://api.example.com/v1/with/a/long/path",
        },
        { key: "MULTI", value: "line one\nline two" },
        { key: "EMPTY", value: "" },
      ]),
    ).toEqual([
      { key: "BASE_URL", detail: `${MASK}path` },
      { key: "EMPTY", detail: MASK },
      { key: "MULTI", detail: `${MASK} two` },
      { key: "TOKEN", detail: MASK },
    ]);
  });
});
