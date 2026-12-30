"use client";

import { Refresh } from "@openstatus/icons";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { useTransition } from "react";
import { toast } from "sonner";

import { Code } from "@/components/common/code";
import { InlineCode } from "@/components/common/inline/code";
import { Link } from "@/components/common/link/link";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardTitle,
} from "@/components/content/form/card";
import { CopyValueButton } from "@/components/content/form/monitor";
import { errorMessage } from "@/lib/trpc/error";

export function heartbeatSnippets(pingUrl: string) {
  return {
    curl: `curl -fsS -m 10 --retry 3 ${pingUrl}`,
    crontab: `0 * * * * /path/to/job.sh && curl -fsS -m 10 --retry 3 ${pingUrl}`,
    "report failures": `/path/to/job.sh && curl -fsS -m 10 --retry 3 ${pingUrl} || curl -fsS -m 10 --retry 3 ${pingUrl}/fail`,
  };
}

function HeartbeatPingUrl({ pingUrl }: { pingUrl: string }) {
  const snippets = heartbeatSnippets(pingUrl);

  return (
    <Grid cols="1" gap="3">
      <Grid cols="1" gap="1.5">
        <Text size="sm" weight="medium">
          Ping URL
        </Text>
        <CopyValueButton
          value={pingUrl}
          successMessage="Copied ping URL to clipboard"
        />
        <Text as="p" size="sm" tone="muted">
          Send a GET, POST or HEAD request when your job finishes, or to the
          same URL ending in <InlineCode>/fail</InlineCode> when it fails: the
          monitor goes down within a minute and recovers on the next ping. A
          POST body (up to 10 KB) is kept with the ping for debugging.
        </Text>
      </Grid>
      <Grid cols="1" gap="1.5">
        <Text size="sm" weight="medium">
          Examples
        </Text>
        <Stack as="ul" gap="2">
          {Object.entries(snippets).map(([label, snippet]) => (
            <Stack as="li" key={label} gap="0.5">
              <Text as="p" size="xs" tone="muted">
                {label}
              </Text>
              <Code>{snippet}</Code>
            </Stack>
          ))}
        </Stack>
      </Grid>
    </Grid>
  );
}

export function FormHeartbeat({
  pingUrl,
  onRegenerateToken,
}: {
  pingUrl: string | null;
  onRegenerateToken: () => Promise<void>;
}) {
  const [isPending, startTransition] = useTransition();

  function regenerate() {
    if (isPending) return;
    startTransition(async () => {
      try {
        const promise = onRegenerateToken();
        toast.promise(promise, {
          loading: "Regenerating...",
          success: pingUrl
            ? "New ping URL ready. Update your job to use it."
            : "Ping URL ready. Add it to your job.",
          error: (error) =>
            errorMessage(error, "Failed to regenerate the ping URL"),
        });
        await promise;
      } catch (error) {
        console.error(error);
      }
    });
  }

  return (
    <FormCard id="heartbeat">
      <FormCardHeader>
        <FormCardTitle>Ping URL</FormCardTitle>
        <FormCardDescription>
          The unique URL your job calls when it finishes.
        </FormCardDescription>
      </FormCardHeader>
      {pingUrl ? (
        <FormCardContent>
          <HeartbeatPingUrl pingUrl={pingUrl} />
        </FormCardContent>
      ) : null}
      <FormCardFooter>
        <FormCardFooterInfo>
          {pingUrl
            ? "Regenerating invalidates the current URL."
            : "This monitor has no ping URL yet."}{" "}
          Learn more about{" "}
          <Link
            href="https://www.openstatus.dev/docs/reference/heartbeat-monitor/"
            rel="noreferrer"
            target="_blank"
          >
            heartbeat monitors
          </Link>
          .
        </FormCardFooterInfo>
        <Button
          size="sm"
          type="button"
          variant="outline"
          onClick={regenerate}
          disabled={isPending}
        >
          <Refresh size={16} />
          {pingUrl
            ? isPending
              ? "Regenerating..."
              : "Regenerate"
            : isPending
              ? "Generating..."
              : "Generate"}
        </Button>
      </FormCardFooter>
    </FormCard>
  );
}
