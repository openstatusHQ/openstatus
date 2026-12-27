"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Refresh } from "@openstatus/icons";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@openstatus/ui/components/ui/alert-dialog";
import { Button } from "@openstatus/ui/components/ui/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { CodeList } from "@/components/common/code-list";
import { InlineCode } from "@/components/common/inline/code";
import { DetailMetaTime } from "@/components/content/detail/detail";
import {
  MessageProse,
  ProcessMessage,
} from "@/components/content/detail/process-message";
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
import {
  SIGNING_SECRET_ENV,
  alertSourceCurl,
  previousTokenExpiry,
} from "@/data/alert-sources.client";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type Source = NonNullable<RouterOutputs["alertSource"]["get"]>;
type Secret = NonNullable<RouterOutputs["alertSource"]["getSecret"]>;
type Preset = NonNullable<RouterOutputs["alertSource"]["listPresets"]>[number];

/** The URL a tool sends to, how to point it there, and a request that works against it. */
export function FormEndpoint({
  source,
  secret,
  preset,
}: {
  source: Source;
  secret: Secret;
  preset: Preset | undefined;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const rotate = useMutation(
    trpc.alertSource.rotateToken.mutationOptions({
      onSuccess: (rotated) =>
        queryClient.setQueryData(
          trpc.alertSource.getSecret.queryKey({ id: source.id }),
          rotated,
        ),
    }),
  );
  const previousUntil = previousTokenExpiry(secret);
  const url = secret.ingestUrl;

  return (
    <FormCard id="endpoint">
      <FormCardHeader>
        <FormCardTitle>Endpoint</FormCardTitle>
        <FormCardDescription>
          The URL your tool sends its alerts to. It contains the source&apos;s
          token: treat it as a secret.
        </FormCardDescription>
      </FormCardHeader>
      <FormCardContent>
        <Grid cols="1" gap="3">
          <Grid cols="1" gap="1.5">
            <Text size="sm" weight="medium">
              URL
            </Text>
            <CopyValueButton
              value={url}
              successMessage="Copied URL to clipboard"
            />
          </Grid>
          {preset?.setup ? (
            <MessageProse>
              <ProcessMessage value={preset.setup} />
            </MessageProse>
          ) : null}
          {/* the example sends JSON, which a form source cannot decode */}
          {preset && source.decode === "json" ? (
            <Grid cols="1" gap="1.5">
              <Text size="sm" weight="medium">
                Example
              </Text>
              <CodeList
                items={[
                  {
                    label: (
                      <>
                        {source.kind === "webhook"
                          ? "Send a sample request"
                          : `Send ${preset.label}'s sample request`}
                        {source.verify.mode === "token" ? null : (
                          <>
                            {"; export the signing secret as "}
                            <InlineCode>{SIGNING_SECRET_ENV}</InlineCode>
                            {" first"}
                          </>
                        )}
                      </>
                    ),
                    code: alertSourceCurl({
                      url,
                      verify: source.verify,
                      headers: preset.fixture.headers,
                      body: preset.fixture.body,
                    }),
                  },
                ]}
              />
            </Grid>
          ) : null}
        </Grid>
      </FormCardContent>
      <FormCardFooter>
        <FormCardFooterInfo>
          {previousUntil ? (
            <>
              The previous URL keeps working until{" "}
              <DetailMetaTime date={previousUntil} />.
            </>
          ) : (
            "Rotating keeps the current URL working for 24 hours."
          )}
        </FormCardFooterInfo>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button size="sm" type="button" variant="outline">
              <Refresh />
              Rotate URL
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Rotate the URL?</AlertDialogTitle>
              <AlertDialogDescription>
                A new token replaces the one in the URL. The current URL keeps
                working for 24 hours, so you can update your tool without
                missing alerts.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={rotate.isPending}
                onClick={() => {
                  const promise = rotate.mutateAsync({ id: source.id });
                  toast.promise(promise, {
                    loading: "Rotating...",
                    success: "URL rotated",
                    error: (error) => errorMessage(error),
                  });
                }}
              >
                Rotate
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </FormCardFooter>
    </FormCard>
  );
}
