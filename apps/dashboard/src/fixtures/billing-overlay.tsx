"use client";

import { Lock } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";

import {
  BillingOverlay,
  BillingOverlayButton,
  BillingOverlayContainer,
  BillingOverlayContent,
  BillingOverlayDescription,
} from "@/components/content/billing/overlay";

/** A locked example under its upgrade overlay: Tab goes straight to "Upgrade". */
export function BillingOverlayFixture() {
  return (
    <BillingOverlayContainer>
      <BillingOverlayContent>
        <Stack gap="4">
          {Array.from({ length: 8 }, (_, i) => (
            <Stack key={i} direction="row" align="center" justify="between">
              <Text>Example row {i + 1}</Text>
              <Button size="sm" variant="outline">
                Edit
              </Button>
            </Stack>
          ))}
        </Stack>
      </BillingOverlayContent>
      <BillingOverlay>
        <BillingOverlayButton>
          <Lock />
          Upgrade
        </BillingOverlayButton>
        <BillingOverlayDescription>
          What the plan adds, in one sentence.
        </BillingOverlayDescription>
      </BillingOverlay>
    </BillingOverlayContainer>
  );
}
