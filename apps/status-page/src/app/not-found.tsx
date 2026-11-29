"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { useRouter } from "next/navigation";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { Suspense } from "react";

import { Link } from "../components/common/link";
import {
  ErrorPanel,
  ErrorPanelButton,
  ErrorPanelDescription,
} from "../components/content/layout/error-panel";
import { ThemeProvider } from "../components/themes/theme-provider";

export default function NotFound() {
  return (
    <NuqsAdapter>
      <Suspense>
        <NotFoundContent />
      </Suspense>
    </NuqsAdapter>
  );
}

function NotFoundContent() {
  const router = useRouter();

  return (
    <ThemeProvider attribute="class" enableSystem disableTransitionOnChange>
      <ErrorPanel>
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
            <Link variant="unstyled" href="/">
              Home
            </Link>
          </Button>
        </Stack>
      </ErrorPanel>
    </ThemeProvider>
  );
}
