"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import * as Sentry from "@sentry/nextjs";
import Link from "next/link";
import { useEffect } from "react";

import { Code } from "@/components/common/code";
import {
  ErrorPanel,
  ErrorPanelHeader,
  ErrorPanelLink,
} from "@/components/content/layout/error-panel";
import {
  AppHeader,
  AppHeaderContent,
} from "@/components/content/nav/app-header";
import { AppSidebarTrigger } from "@/components/nav/app-sidebar";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <>
      <AppHeader navOnly>
        <AppHeaderContent>
          <AppSidebarTrigger />
        </AppHeaderContent>
      </AppHeader>
      <ErrorPanel>
        <ErrorPanelHeader>
          <Text as="p" tone="destructive" font="mono">
            500 Error
          </Text>
          <Text as="h2" font="cal" tone="foreground" size="2xl">
            Something went wrong
          </Text>
          <Text as="p" tone="muted" size="sm">
            An unexpected error occurred. If this keeps happening, please{" "}
            <ErrorPanelLink href="mailto:ping@openstatus.dev">
              contact us
            </ErrorPanelLink>
            .
          </Text>
        </ErrorPanelHeader>
        {process.env.NODE_ENV === "development" && (
          <Code tone="destructive">
            {error.message}
            {error.stack && `\n\n${error.stack}`}
          </Code>
        )}
        <Stack direction="row" align="center" justify="center" gap="4">
          <Button variant="outline" onClick={reset}>
            Try again
          </Button>
          <Button asChild>
            <Link href="/overview">Home</Link>
          </Button>
        </Stack>
      </ErrorPanel>
    </>
  );
}
