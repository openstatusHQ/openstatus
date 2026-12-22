import { describe, expect, it } from "vitest";

import { resolveDotPath } from "../path";
import { extractTemplatePaths, renderTemplate } from "../template";

describe("resolveDotPath", () => {
  it("resolves simple nested paths", () => {
    const root = {
      severity: "critical",
      trigger: { title: "DB down", severity: "major" },
      loop: { iteration: 2, maxIterations: 3 },
    };
    expect(resolveDotPath(root, "severity")).toBe("critical");
    expect(resolveDotPath(root, "trigger.title")).toBe("DB down");
    expect(resolveDotPath(root, "loop.iteration")).toBe(2);
    expect(resolveDotPath(root, "missing.path")).toBeUndefined();
  });

  it("prefers exact flat dotted keys under attributes.* and trigger.attributes.*", () => {
    const root = {
      attributes: {
        "k8s.cluster.name": "prod-eu-1",
        "app.kubernetes.io/name": "checkout",
        k8s: { cluster: { name: "nested-should-lose" } },
        nested: { deep: { key: "nested-value" } },
      },
      trigger: {
        attributes: {
          "service.name": "payments-api",
        },
      },
    };
    expect(resolveDotPath(root, "attributes.k8s.cluster.name")).toBe(
      "prod-eu-1",
    );
    expect(resolveDotPath(root, "attributes.app.kubernetes.io/name")).toBe(
      "checkout",
    );
    expect(resolveDotPath(root, "attributes.nested.deep.key")).toBe(
      "nested-value",
    );
    expect(resolveDotPath(root, "trigger.attributes.service.name")).toBe(
      "payments-api",
    );
  });

  it("blocks prototype pollution segments", () => {
    const root = {
      attributes: { env: "prod" },
    };
    expect(resolveDotPath(root, "__proto__")).toBeUndefined();
    expect(resolveDotPath(root, "constructor")).toBeUndefined();
    expect(resolveDotPath(root, "prototype")).toBeUndefined();
    expect(resolveDotPath(root, "attributes.__proto__")).toBeUndefined();
    expect(resolveDotPath(root, "attributes.constructor.name")).toBeUndefined();
    expect(resolveDotPath(root, "attributes.toString")).toBeUndefined();
  });
});

describe("extractTemplatePaths and renderTemplate", () => {
  it("extracts placeholders trimmed", () => {
    expect(
      extractTemplatePaths(
        "[{{severity}}] {{ trigger.title }} #{{loop.iteration}}",
      ),
    ).toEqual(["severity", "trigger.title", "loop.iteration"]);
  });

  it("renders primitives, missing values, arrays, and objects safely", () => {
    const root = {
      severity: "critical",
      title: "API 5xx spike",
      count: 42,
      active: true,
      summary: null,
      tags: ["eu", "prod"],
      meta: { region: "cdg", code: 503 },
      nestedArr: [["a"], ["b"]],
      attributes: { "k8s.cluster.name": "prod-eu-1" },
      trigger: { title: "Original title" },
      loop: { iteration: 1, maxIterations: 3 },
    };

    expect(
      renderTemplate(
        "[{{severity}}] {{title}} ({{trigger.title}}) cluster={{attributes.k8s.cluster.name}} #{{loop.iteration}}/{{loop.maxIterations}}",
        root,
      ),
    ).toBe("[critical] API 5xx spike (Original title) cluster=prod-eu-1 #1/3");

    expect(renderTemplate("missing={{nope}} null={{summary}}", root)).toBe(
      "missing= null=",
    );
    expect(renderTemplate("count={{count}} active={{active}}", root)).toBe(
      "count=42 active=true",
    );
    expect(renderTemplate("tags={{tags}}", root)).toBe("tags=eu, prod");
    expect(renderTemplate("meta={{meta}}", root)).toBe(
      'meta={"region":"cdg","code":503}',
    );
    expect(renderTemplate("nested={{nestedArr}}", root)).toBe(
      'nested=[["a"],["b"]]',
    );
    expect(renderTemplate("proto={{constructor.name}}", root)).toBe("proto=");
  });

  it("handles nested, empty, and malformed braces in linear time", () => {
    const root = { severity: "critical" };

    expect(renderTemplate("{{a{{severity}}", root)).toBe("{{acritical");
    expect(renderTemplate("{{{severity}}}", root)).toBe("{critical}");
    expect(renderTemplate("{{}}", root)).toBe("{{}}");
    expect(renderTemplate("{{a}b}}", root)).toBe("{{a}b}}");
    expect(renderTemplate("{{a} {{severity}}", root)).toBe("{{a} critical");

    expect(extractTemplatePaths("{{a{{severity}}")).toEqual(["severity"]);
    expect(extractTemplatePaths("{{}}")).toEqual([]);
    expect(extractTemplatePaths("{{a}b}}")).toEqual([]);

    const repeatedOpen = "{{{{".repeat(25_000);
    const repeatedPipe = "{{{{|".repeat(25_000);
    expect(renderTemplate(repeatedOpen, root)).toBe(repeatedOpen);
    expect(renderTemplate(repeatedPipe, root)).toBe(repeatedPipe);
    expect(extractTemplatePaths(repeatedOpen)).toEqual([]);
    expect(extractTemplatePaths(repeatedPipe)).toEqual([]);
  });
});
