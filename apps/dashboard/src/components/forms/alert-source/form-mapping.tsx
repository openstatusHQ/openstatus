"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { RouterOutputs } from "@openstatus/api";
import type { AlertSourceDecode } from "@openstatus/db/src/schema/alerts/constants";
import {
  type AlertSourceMapping,
  alertSourceMappingSchema,
} from "@openstatus/db/src/schema/alerts/mapping";
import { Stack } from "@openstatus/ui/components/custom/stack";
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
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { Label } from "@openstatus/ui/components/ui/label";
import { useMutation } from "@tanstack/react-query";
import { useId, useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Code } from "@/components/common/code";
import { InlineCode } from "@/components/common/inline/code";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardHeader,
  FormCardSeparator,
  FormCardTitle,
} from "@/components/content/form/card";
import { CodeTextarea } from "@/components/content/form/controls";
import { FormCardItem, FormRoot } from "@/components/content/form/layout";
import { formatAlertBody } from "@/data/alert-sources.client";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type Preset = NonNullable<RouterOutputs["alertSource"]["listPresets"]>[number];
type Preview = NonNullable<RouterOutputs["alertSource"]["previewMapping"]>;

// fits the webhook preset's fixture, so Preview works before anything is edited
const WEBHOOK_STARTER: AlertSourceMapping = {
  fields: {
    dedupKey: { path: "body.check" },
    action: {
      path: "body.state",
      map: { alerting: "trigger", ok: "resolve" },
    },
    title: { path: "body.check" },
    severity: {
      path: "body.priority",
      map: { high: "major", low: "minor" },
      default: "minor",
    },
    description: { path: "body.message" },
    sourceUrl: { path: "body.url" },
    labels: { path: "body.tags" },
  },
};

function stringify(mapping: AlertSourceMapping | null) {
  return mapping ? JSON.stringify(mapping, null, 2) : "";
}

function parseMapping(
  text: string,
): { mapping: AlertSourceMapping } | { error: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { error: "The mapping is not valid JSON." };
  }
  const parsed = alertSourceMappingSchema.safeParse(json);
  if (parsed.success) return { mapping: parsed.data };
  const issue = parsed.error.issues[0];
  return {
    error: issue
      ? `${issue.path.join(".") || "mapping"}: ${issue.message}`
      : "The mapping is invalid.",
  };
}

const schema = z.object({
  mapping: z.string().superRefine((text, ctx) => {
    const parsed = parseMapping(text);
    if ("error" in parsed)
      ctx.addIssue({ code: "custom", message: parsed.error });
  }),
});

type FormValues = z.infer<typeof schema>;

/** A JSON mapping checked against the schema and previewed on a sample; `onReset` goes back to the preset's. */
export function FormMapping({
  defaultValues,
  preset,
  decode,
  onSubmit,
  onReset,
}: {
  /** The saved mapping: the source's own, else the preset's. */
  defaultValues: { mapping: AlertSourceMapping | null };
  preset: Preset;
  decode: AlertSourceDecode;
  onSubmit: (mapping: AlertSourceMapping) => Promise<void>;
  onReset?: () => Promise<void>;
}) {
  const trpc = useTRPC();
  const sampleId = useId();
  const [isPending, startTransition] = useTransition();
  const saved = stringify(defaultValues.mapping);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { mapping: saved || stringify(WEBHOOK_STARTER) },
  });
  const [sample, setSample] = useState(formatAlertBody(preset.fixture.body));
  const [preview, setPreview] = useState<Preview | null>(null);
  const unchanged = form.watch("mapping") === saved;

  const previewMutation = useMutation(
    trpc.alertSource.previewMapping.mutationOptions({
      onSuccess: (result) => setPreview(result ?? null),
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );

  function save(action: () => Promise<void>, next: string) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = action();
        toast.promise(promise, {
          loading: "Saving...",
          success: "Saved",
          error: (error) => errorMessage(error, "Failed to save"),
        });
        await promise;
        form.reset({ mapping: next });
      } catch (error) {
        console.error(error);
      }
    });
  }

  function submitAction(values: FormValues) {
    const parsed = parseMapping(values.mapping);
    if ("error" in parsed) return;
    save(() => onSubmit(parsed.mapping), values.mapping);
  }

  async function runPreview() {
    if (!(await form.trigger("mapping"))) return;
    const parsed = parseMapping(form.getValues("mapping"));
    if ("error" in parsed) return;
    previewMutation.mutate({
      decode,
      mapping: parsed.mapping,
      sample: { headers: preset.fixture.headers, body: sample },
    });
  }

  return (
    <Form {...form}>
      <FormRoot layout="none" onSubmit={form.handleSubmit(submitAction)}>
        <FormCard id="mapping">
          <FormCardHeader>
            <FormCardTitle>Mapping</FormCardTitle>
            <FormCardDescription>
              Which field of a request is the dedup key, which value means
              firing or resolved, and where the title comes from. Paths start at{" "}
              <InlineCode>body</InlineCode>, <InlineCode>headers</InlineCode> or{" "}
              <InlineCode>item</InlineCode> (inside{" "}
              <InlineCode>iterate</InlineCode>
              ).
            </FormCardDescription>
          </FormCardHeader>
          <FormCardSeparator />
          <FormCardContent grid="1">
            <FormField
              control={form.control}
              name="mapping"
              render={({ field }) => (
                <FormCardItem>
                  <FormLabel>Mapping</FormLabel>
                  <FormControl>
                    <CodeTextarea spellCheck={false} {...field} />
                  </FormControl>
                  {!saved ? (
                    <FormDescription>
                      Not saved yet: requests fail until a mapping is submitted.
                    </FormDescription>
                  ) : preset.mapping && !onReset ? (
                    <FormDescription>
                      The {preset.label} preset&apos;s mapping. An edit is saved
                      for this source only.
                    </FormDescription>
                  ) : null}
                  <FormMessage />
                </FormCardItem>
              )}
            />
          </FormCardContent>
          <FormCardSeparator />
          <FormCardContent grid="1">
            <FormCardHeader nested>
              <FormCardTitle>Preview</FormCardTitle>
              <FormCardDescription>
                Run the mapping above on a request body, without saving it.
              </FormCardDescription>
            </FormCardHeader>
            <FormItem>
              <Label htmlFor={sampleId}>Sample body</Label>
              <CodeTextarea
                id={sampleId}
                spellCheck={false}
                value={sample}
                onChange={(event) => setSample(event.target.value)}
              />
            </FormItem>
            <Stack direction="row">
              <Button
                size="sm"
                type="button"
                variant="outline"
                disabled={previewMutation.isPending}
                onClick={runPreview}
              >
                {previewMutation.isPending ? "Previewing..." : "Preview"}
              </Button>
            </Stack>
            {preview ? (
              "error" in preview ? (
                <Code tone="destructive">{preview.error}</Code>
              ) : (
                <Stack gap="2">
                  <Text as="p" tone="muted" size="sm">
                    {preview.alerts.length === 1
                      ? "1 alert"
                      : `${preview.alerts.length} alerts`}
                    {preview.ignored > 0 ? `, ${preview.ignored} ignored` : ""}
                  </Text>
                  {preview.alerts.length > 0 ? (
                    <Code>{JSON.stringify(preview.alerts, null, 2)}</Code>
                  ) : null}
                </Stack>
              )
            ) : null}
          </FormCardContent>
          <FormCardFooter wrap>
            <Stack direction="row" align="center" gap="2">
              {onReset ? (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      size="sm"
                      type="button"
                      variant="ghost"
                      disabled={isPending}
                    >
                      Reset to preset
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Reset to the preset?</AlertDialogTitle>
                      <AlertDialogDescription>
                        The saved custom mapping is deleted and the source maps
                        alerts with the {preset.label} preset again, starting
                        with the next request.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => save(onReset, stringify(preset.mapping))}
                      >
                        Reset
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              ) : null}
              <Button size="sm" type="submit" disabled={isPending || unchanged}>
                {isPending ? "Submitting..." : "Submit"}
              </Button>
            </Stack>
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
