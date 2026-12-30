import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { OptionList, type OptionListItem } from "./option-list";

const noop = () => {};
const items: OptionListItem[] = [
  { id: 1, label: "Website" },
  {
    id: 7,
    label: "API",
    children: [
      { id: 2, label: "REST" },
      { id: 3, label: "GraphQL" },
    ],
  },
];

function render(props: Partial<React.ComponentProps<typeof OptionList>> = {}) {
  return renderToStaticMarkup(
    <OptionList items={items} value={[]} onValueChange={noop} {...props} />,
  );
}

/** Select all, then a box per leaf, group and child. */
function states(value: number[]) {
  const html = render({ value });
  return [...html.matchAll(/role="checkbox" aria-checked="([^"]+)"/g)].map(
    (m) => m[1],
  );
}

describe("OptionList", () => {
  it("renders select all and a box per leaf, group and child", () => {
    expect(states([])).toEqual(["false", "false", "false", "false", "false"]);
  });

  it("marks a partial selection as indeterminate on select all and the group", () => {
    expect(states([2])).toEqual(["mixed", "false", "mixed", "true", "false"]);
  });

  it("marks a full selection as checked", () => {
    expect(states([1, 2, 3])).toEqual(["true", "true", "true", "true", "true"]);
  });

  it("counts leaves, never the group", () => {
    expect(render({ value: [2] }).replaceAll("<!-- -->", "")).toContain(
      "1/3 selected",
    );
  });

  it("ignores selected ids that are not in the list", () => {
    expect(render({ value: [2, 99] }).replaceAll("<!-- -->", "")).toContain(
      "1/3 selected",
    );
  });

  it("counts a selected disabled child in its group", () => {
    const html = render({
      items: [
        {
          id: 7,
          label: "API",
          children: [
            { id: 2, label: "REST", disabled: true },
            { id: 3, label: "GraphQL" },
            { id: 4, label: "gRPC" },
          ],
        },
      ],
      value: [2, 3, 4],
    }).replaceAll("<!-- -->", "");
    expect(html).toContain("3/3 selected");
    expect(html).toContain(">3/3<");
  });

  it("hides a group without children", () => {
    const html = render({
      items: [{ id: 9, label: "Empty group", children: [] }],
    });
    expect(html).not.toContain("Empty group");
  });

  it("says so when there is nothing to pick", () => {
    expect(render({ items: [], noun: "monitors" })).toContain(
      "No monitors yet.",
    );
  });

  it("offers select all only when more than one option can be toggled", () => {
    const html = render({
      items: [
        { id: 1, label: "Email" },
        { id: 2, label: "Slack", disabled: true },
      ],
    });
    expect(html).not.toContain("Select all");
  });

  it("offers a search only for a long list", () => {
    expect(render()).not.toContain('data-slot="search-field"');
    const many = Array.from({ length: 9 }, (_, i) => ({
      id: i,
      label: `Monitor ${i}`,
    }));
    expect(render({ items: many })).toContain('data-slot="search-field"');
  });
});
