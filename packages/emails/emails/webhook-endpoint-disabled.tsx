/** @jsxRuntime automatic @jsxImportSource react */

import { z } from "zod";

import { Actions } from "./_components/actions";
import { Footer } from "./_components/footer";
import { formatDateTime } from "./_components/format";
import { Heading, Mono } from "./_components/heading";
import { KeyValue, type KeyValueRow } from "./_components/key-value";
import { Layout } from "./_components/layout";
import { Steps } from "./_components/steps";

const WebhookEndpointDisabledSchema = z.object({
  /** The endpoint's host only: a path can carry a token. */
  endpointHost: z.string(),
  description: z.string().nullish(),
  /** `gone`: it answered 410. `failing`: no delivery succeeded for 24 hours. */
  reason: z.enum(["gone", "failing"]),
  disabledAt: z.string(),
});

export type WebhookEndpointDisabledProps = z.infer<
  typeof WebhookEndpointDisabledSchema
>;

const WEBHOOKS_URL = "https://app.openstatus.dev/developers/webhooks";

export function webhookEndpointDisabledSubject(
  props: Pick<WebhookEndpointDisabledProps, "endpointHost">,
): string {
  return `Webhook endpoint disabled — "${props.endpointHost}" stopped accepting events`;
}

const WebhookEndpointDisabledEmail = (props: WebhookEndpointDisabledProps) => {
  const isGone = props.reason === "gone";
  const rows: KeyValueRow[] = [
    { label: "Endpoint", value: props.endpointHost, mono: true },
  ];
  if (props.description) {
    rows.push({ label: "Description", value: props.description });
  }
  rows.push(
    {
      label: "Reason",
      value: isGone ? "Responded 410 Gone" : "Failing for 24 hours",
    },
    { label: "Disabled", value: formatDateTime(props.disabledAt) },
  );

  return (
    <Layout
      preview="openstatus stopped sending events to this endpoint. Re-enable it once it accepts them again."
      pill={{ tone: "danger", label: "Disabled" }}
      footer={
        <Footer reason="You get this because you are a member of this workspace." />
      }
    >
      <Heading
        title={
          <>
            Webhook endpoint <Mono>{props.endpointHost}</Mono> is disabled
          </>
        }
      >
        {isGone
          ? "The endpoint answered 410 Gone, so openstatus stopped sending events to it and dropped the deliveries still waiting."
          : "No delivery to this endpoint succeeded for 24 hours, so openstatus stopped sending events to it and dropped the deliveries still waiting."}
      </Heading>
      <KeyValue rows={rows} />
      <Steps
        label="To receive events again"
        items={[
          "Check the failed deliveries for the status and response the endpoint returned.",
          "Fix the endpoint, or point the webhook at its new URL.",
          "Re-enable the endpoint and replay the deliveries you need.",
        ]}
      />
      <Actions primary={{ label: "View webhooks", href: WEBHOOKS_URL }} />
    </Layout>
  );
};

WebhookEndpointDisabledEmail.PreviewProps = {
  endpointHost: "hooks.example.com",
  description: "Incident bot",
  reason: "failing",
  disabledAt: "2026-12-14T10:30:00Z",
} satisfies WebhookEndpointDisabledProps;

export default WebhookEndpointDisabledEmail;
