import { z } from "zod";

// What the trial surfaces show of the card Stripe charges; null on the row
// means none is on file. Mirrored by the subscription webhooks only.
export const paymentMethodSchema = z.object({
  brand: z.string(),
  last4: z.string().nullable(),
});

export type PaymentMethod = z.infer<typeof paymentMethodSchema>;
