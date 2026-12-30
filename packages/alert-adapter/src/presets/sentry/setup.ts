export const setup = `Sentry sends alerts through an internal integration:

1. In Sentry, open **Settings → Developer Settings → Custom Integrations** and create an internal integration.
2. Set the webhook URL to this source's URL and enable **Alert Rule Action**.
3. Copy the integration's **Client Secret** into this source's signing secret.
4. In an issue alert rule, add the action "Send a notification via" this integration.

Sentry never sends a resolve, so each alert closes after 60 minutes without a new event.`;
