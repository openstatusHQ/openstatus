/** @jsxRuntime automatic @jsxImportSource react */

import { Text } from "react-email";
import { z } from "zod";

import { Footer } from "./_components/footer";
import { formatDateTime } from "./_components/format";
import { Heading, Mono } from "./_components/heading";
import { KeyValue, type KeyValueRow } from "./_components/key-value";
import { Layout } from "./_components/layout";

const EscalationAlertSchema = z.object({
  runId: z.number().int(),
  nodeId: z.string(),
  pathName: z.string(),
  stepLabel: z.string().nullable().optional(),
  title: z.string(),
  summary: z.string().nullable().optional(),
  message: z.string(),
  severity: z.string(),
  urgency: z.enum(["high", "low"]),
  triggeredAt: z.string(),
});

export type EscalationAlertProps = z.infer<typeof EscalationAlertSchema>;

export function escalationAlertSubject(
  props: Pick<EscalationAlertProps, "severity" | "title" | "urgency">,
): string {
  const prefix = props.urgency === "high" ? "[URGENT] " : "";
  return `${prefix}[${props.severity.toUpperCase()}] ${props.title}`;
}

const EscalationAlertEmail = (props: EscalationAlertProps) => {
  const isHigh = props.urgency === "high";
  const rows: KeyValueRow[] = [
    { label: "Path", value: props.pathName },
    ...(props.stepLabel ? [{ label: "Step", value: props.stepLabel }] : []),
    { label: "Severity", value: props.severity, mono: true },
    { label: "Urgency", value: props.urgency, mono: true },
    { label: "Run ID", value: `#${props.runId}`, mono: true },
    { label: "Triggered at", value: formatDateTime(props.triggeredAt) },
  ];

  return (
    <Layout
      preview={props.message}
      pill={
        isHigh
          ? { tone: "danger", label: "Escalation · High" }
          : { tone: "warning", label: "Escalation · Low" }
      }
      footer={
        <Footer reason="You get this because this email is configured on an escalation path." />
      }
    >
      <Heading
        title={
          <>
            {props.title} <Mono>#{props.runId}</Mono>
          </>
        }
      >
        {props.summary ?? props.message}
      </Heading>
      {props.summary && props.message !== props.summary ? (
        <Text className="text-[14px] leading-[22px] text-[#374151]">
          {props.message}
        </Text>
      ) : null}
      <KeyValue rows={rows} />
    </Layout>
  );
};

export default EscalationAlertEmail;
