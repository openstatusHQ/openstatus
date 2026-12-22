import {
  MessageProse,
  ProcessMessage,
} from "@/components/content/detail/process-message";

const value = `Send a \`POST\` with a JSON body to the URL above.

1. Open **Alerting → Contact points** and add a **Webhook** integration.
2. Keep the header \`X-Grafana-Alerting-Signature\`.

\`\`\`yaml
receivers:
  - name: openstatus
\`\`\``;

export function MessageProseFixture() {
  return (
    <MessageProse>
      <ProcessMessage value={value} />
    </MessageProse>
  );
}
