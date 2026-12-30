import { StatusCalendar } from "@openstatus/ui/components/blocks/status-calendar";
import { addDays, format, startOfMonth } from "date-fns";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

// `packages/ui` has no test setup; this is the calendar's main consumer.
function render(props: Partial<ComponentProps<typeof StatusCalendar>>) {
  const html = renderToStaticMarkup(<StatusCalendar markers={[]} {...props} />);
  const disabledDays = [...html.matchAll(/<div[^>]*data-day="([^"]+)"[^>]*>/g)]
    .filter(([tag]) => tag.includes('data-day-state="disabled"'))
    .map(([, day]) => day);
  const navDisabled = (label: RegExp) => {
    const button = [...html.matchAll(/<button[^>]*>/g)]
      .map(([tag]) => tag)
      .find((tag) => label.test(tag));
    if (!button) throw new Error(`no ${label} button`);
    return / disabled=""/.test(button);
  };
  return {
    disabledDays,
    previousDisabled: navDisabled(/aria-label="[^"]*prev/i),
    nextDisabled: navDisabled(/aria-label="[^"]*next/i),
  };
}

const key = (date: Date) => format(date, "yyyy-MM-dd");
const range = { from: new Date(2025, 2, 10), to: new Date(2025, 4, 20) };

describe("StatusCalendar range", () => {
  it("blocks the days before `from`, and going further back", () => {
    const { disabledDays, previousDisabled, nextDisabled } = render({
      month: new Date(2025, 2, 1),
      range,
    });
    expect(disabledDays).toHaveLength(9);
    expect(disabledDays.at(-1)).toBe("2025-03-09");
    expect(previousDisabled).toBe(true);
    expect(nextDisabled).toBe(false);
  });

  it("blocks the days after `to`, and going further ahead", () => {
    const { disabledDays, previousDisabled, nextDisabled } = render({
      month: new Date(2025, 4, 1),
      range,
    });
    expect(disabledDays).toHaveLength(11);
    expect(disabledDays[0]).toBe("2025-05-21");
    expect(previousDisabled).toBe(false);
    expect(nextDisabled).toBe(true);
  });

  it("leaves a month inside the range open both ways", () => {
    expect(render({ month: new Date(2025, 3, 1), range })).toEqual({
      disabledDays: [],
      previousDisabled: false,
      nextDisabled: false,
    });
  });

  it("has no lower bound without `from`", () => {
    expect(render({ month: new Date(2000, 0, 1) })).toEqual({
      disabledDays: [],
      previousDisabled: false,
      nextDisabled: false,
    });
  });

  it("ends today without `to`, or on a later marker", () => {
    const month = startOfMonth(addDays(new Date(), 62));
    const marked = addDays(month, 9);
    const marker = {
      id: 1,
      date: marked,
      status: "info",
      type: "maintenance",
      name: "Upgrade",
    } as const;

    const unmarked = render({ month });
    expect(unmarked.disabledDays[0]).toBe(key(month));
    expect(unmarked.nextDisabled).toBe(true);

    const { disabledDays } = render({ month, markers: [marker] });
    expect(disabledDays).not.toContain(key(marked));
    expect(disabledDays[0]).toBe(key(addDays(marked, 1)));
  });
});
