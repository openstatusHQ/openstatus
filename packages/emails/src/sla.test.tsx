/** @jsxRuntime automatic @jsxImportSource react */

import "./test-preload.ts";
import { render } from "react-email";
import { expect, test } from "vitest";

import SlaMonthReportEmail, {
  slaMonthReportSubject,
} from "../emails/sla-month-report";
import SlaReportEmail, { slaReportSubject } from "../emails/sla-report";

const props = SlaMonthReportEmail.PreviewProps;

test("sla month report states the figure, the target and the verdict", async () => {
  expect(slaMonthReportSubject(props)).toBe(
    "Acme, November 2026: 99.71% against 99.5%, met",
  );
  const html = await render(<SlaMonthReportEmail {...props} />);
  expect(html).toContain("TARGET MET");
  expect(html).toContain("2 h 5 min");
  expect(html).toContain("Enterprise 99.5%");

  const missed = { ...props, percentage: 99.2, met: false };
  expect(slaMonthReportSubject(missed)).toContain("missed");
  expect(await render(<SlaMonthReportEmail {...missed} />)).toContain(
    "TARGET MISSED",
  );
});

test("sla report carries the figures, the notes and the lists", async () => {
  const report = SlaReportEmail.PreviewProps;
  expect(slaReportSubject(report)).toBe(
    "SLA report Acme, November 2026: 99.412% against 99.5%, missed",
  );
  expect(slaReportSubject({ ...report, version: 2 })).toContain("(version 2)");
  const html = await render(<SlaReportEmail {...report} />);
  expect(html).toContain("TARGET MISSED");
  expect(html).toContain("Failover re-tested on 18 November");
  expect(html).toContain("Planned maintenance");
  // announced 18 Nov 09:00, starts 20 Nov 21:00
  expect(html).toContain("announced 60 h ahead");
});

test("the reminder variant says the report is still unpublished", async () => {
  const reminder = { ...props, reminder: true };
  expect(slaMonthReportSubject(reminder)).toMatch(/^Reminder: /);
  expect(await render(<SlaMonthReportEmail {...reminder} />)).toContain(
    "not published yet",
  );
});
