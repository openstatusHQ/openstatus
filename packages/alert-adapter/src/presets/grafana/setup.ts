export const setup = `In Grafana, open **Alerting → Contact points** and add a **Webhook** integration:

1. Set the URL to this source's URL, method \`POST\`.
2. Under **HMAC Signature**, paste this source's signing secret. Keep the header \`X-Grafana-Alerting-Signature\`.
3. Leave its timestamp header option empty: this source checks a signature over the body alone.
4. Use the contact point in a notification policy.

Each alert is keyed by its fingerprint and titled by its \`alertname\`.`;
