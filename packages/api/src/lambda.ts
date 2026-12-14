import { apiKeyRouter } from "./router/apiKey";
import { blobRouter } from "./router/blob";
import { emailRouter } from "./router/email";
import { integrationRouter } from "./router/integration";
import { slackUserRouter } from "./router/slackUser";
import { ssoRouter } from "./router/sso";
import { stripeRouter } from "./router/stripe";
import { subscriberNotificationRouter } from "./router/subscriber-notification";
import { webhookEndpointRouter } from "./router/webhookEndpoint";
import { createTRPCRouter } from "./trpc";
// Deployed to /trpc/lambda/**
export const lambdaRouter = createTRPCRouter({
  stripeRouter: stripeRouter,
  emailRouter: emailRouter,
  apiKey: apiKeyRouter,
  integrationRouter: integrationRouter,
  slackUser: slackUserRouter,
  blob: blobRouter,
  subscriberNotification: subscriberNotificationRouter,
  sso: ssoRouter,
  webhookEndpoint: webhookEndpointRouter,
});

export { stripe } from "./router/stripe/shared";
export { webhookRouter } from "./router/stripe/webhook";
