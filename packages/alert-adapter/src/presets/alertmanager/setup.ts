export const setup = `Add a webhook receiver to \`alertmanager.yml\` and route alerts to it:

\`\`\`yaml
receivers:
  - name: openstatus
    webhook_configs:
      - url: <this source's URL>
        send_resolved: true
        max_alerts: 100
        http_config:
          authorization:
            type: Bearer
            credentials: <this source's signing secret>
\`\`\`

Alertmanager cannot sign requests, so the secret is sent as a bearer token. Each alert is keyed by its fingerprint; \`severity\` labels map \`critical\` to critical, \`warning\` to minor, and \`none\` is ignored.`;
