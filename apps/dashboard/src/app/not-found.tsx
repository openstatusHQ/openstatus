"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  ErrorPanel,
  ErrorPanelButton,
  ErrorPanelDescription,
} from "@/components/content/layout/error-panel";

export default function NotFound() {
  const router = useRouter();

  return (
    <ErrorPanel variant="root">
      <Stack gap="1">
        <Text as="p" tone="foreground" font="mono">
          404 Page not found
        </Text>
        <Text as="h2" font="cal" tone="foreground" size="2xl">
          Oops, something went wrong.
        </Text>
        <ErrorPanelDescription>
          The page you are looking for doesn&apos;t exist.
        </ErrorPanelDescription>
      </Stack>
      <Stack
        direction={{ base: "column", sm: "row" }}
        align="center"
        justify="center"
        gap="4"
      >
        <ErrorPanelButton variant="outline" onClick={router.back}>
          Go Back
        </ErrorPanelButton>
        <Button size="lg" asChild>
          <Link href="/">Home</Link>
        </Button>
      </Stack>
    </ErrorPanel>
  );
}
