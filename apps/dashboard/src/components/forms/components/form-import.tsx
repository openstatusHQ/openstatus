"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Warning } from "@openstatus/icons";
import {
  BetterstackIcon,
  ChecklyIcon,
  InstatusIcon,
  StatuspageIcon,
} from "@openstatus/icons/brand";
import type { ImportSummary } from "@openstatus/importers/types";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Badge } from "@openstatus/ui/components/ui/badge";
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
import { Input } from "@openstatus/ui/components/ui/input";
import { Switch } from "@openstatus/ui/components/ui/switch";
import { useMutation } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Link } from "@/components/common/link/link";
import { Note } from "@/components/common/note/note";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardHeader,
  FormCardSeparator,
  FormCardTitle,
} from "@/components/content/form/card";
import { FormCardItem, FormRoot } from "@/components/content/form/layout";
import {
  FormRadioCard,
  FormRadioCardInput,
  FormRadioCardLabel,
  FormRadioCards,
  FormRadioCardsContact,
} from "@/components/content/form/parts";
import { canImport } from "@/components/forms/components/import-preview";
import { useTRPC } from "@/lib/trpc/client";

const schema = z.object({
  provider: z.enum(["statuspage", "betterstack", "instatus", "checkly"]),
  apiKey: z.string().min(1, "API key is required"),
  statuspagePageId: z.string().optional(),
  betterstackStatusPageId: z.string().optional(),
  instatusPageId: z.string().optional(),
  checklyAccountId: z.string().optional(),
  checklyStatusPageId: z.string().optional(),
  includeMonitors: z.boolean(),
  includeStatusReports: z.boolean(),
  includeSubscribers: z.boolean(),
  includeComponents: z.boolean(),
});

export type ImportFormValues = z.input<typeof schema>;

function getPhaseCount(preview: ImportSummary, phase: string): number {
  return preview.phases.find((p) => p.phase === phase)?.resources.length ?? 0;
}

const PHASE_LABELS: Record<string, string> = {
  monitors: "Monitors",
  componentGroups: "Component groups",
  monitorGroups: "Monitor groups",
  sections: "Sections",
  components: "Components",
  incidents: "Status reports",
  maintenances: "Maintenances",
  subscribers: "Subscribers",
};

export function FormImport({
  pageId,
  onSubmit,
}: {
  pageId: number;
  onSubmit: (values: ImportFormValues) => Promise<ImportSummary>;
}) {
  const form = useForm<ImportFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      provider: undefined,
      apiKey: "",
      statuspagePageId: "",
      betterstackStatusPageId: "",
      instatusPageId: "",
      checklyAccountId: "",
      checklyStatusPageId: "",
      includeMonitors: true,
      includeStatusReports: true,
      includeSubscribers: false,
      includeComponents: true,
    },
  });
  const [isPending, startTransition] = useTransition();
  const trpc = useTRPC();
  const watchProvider = form.watch("provider");
  const watchApiKey = form.watch("apiKey");
  const watchStatuspagePageId = form.watch("statuspagePageId");
  const watchBetterstackStatusPageId = form.watch("betterstackStatusPageId");
  const watchInstatusPageId = form.watch("instatusPageId");
  const watchChecklyAccountId = form.watch("checklyAccountId");
  const watchChecklyStatusPageId = form.watch("checklyStatusPageId");

  const previewMutation = useMutation(
    trpc.import.preview.mutationOptions({
      onError: (error) => {
        if (isTRPCClientError(error)) {
          toast.error(error.message);
        } else {
          toast.error("Failed to preview import");
        }
      },
    }),
  );

  async function runPreview() {
    const apiKey = form.getValues("apiKey");
    if (!apiKey) {
      form.setError("apiKey", { message: "API key is required" });
      return;
    }
    if (watchProvider === "checkly" && !form.getValues("checklyAccountId")) {
      form.setError("checklyAccountId", { message: "Account ID is required" });
      return;
    }
    previewMutation.mutate({
      provider: watchProvider,
      apiKey: watchApiKey,
      statuspagePageId:
        watchProvider === "statuspage"
          ? watchStatuspagePageId || undefined
          : undefined,
      betterstackStatusPageId:
        watchProvider === "betterstack"
          ? watchBetterstackStatusPageId || undefined
          : undefined,
      instatusPageId:
        watchProvider === "instatus"
          ? watchInstatusPageId || undefined
          : undefined,
      checklyAccountId:
        watchProvider === "checkly"
          ? watchChecklyAccountId || undefined
          : undefined,
      checklyStatusPageId:
        watchProvider === "checkly"
          ? watchChecklyStatusPageId || undefined
          : undefined,
      pageId,
    });
  }

  function submitAction(values: ImportFormValues) {
    if (isPending || !canImport(previewMutation.data)) return;

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Importing...",
          success: (result) => {
            if (result.status === "partial")
              return "Import completed with warnings";
            return "Import completed";
          },
          error: (error) => {
            if (isTRPCClientError(error)) {
              return error.message;
            }
            return "Import failed";
          },
        });
        await promise;
      } catch (error) {
        console.error(error);
      }
    });
  }
  return (
    <Form {...form}>
      <FormRoot layout="none" onSubmit={form.handleSubmit(submitAction)}>
        <FormCard id="import">
          <FormCardHeader>
            <FormCardTitle>Import</FormCardTitle>
            <FormCardDescription>
              Import components, incidents, and subscribers from an external
              status page provider.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardSeparator />
          <FormCardContent>
            <FormField
              control={form.control}
              name="provider"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Provider</FormLabel>
                  <FormControl>
                    <FormRadioCards
                      cols="4"
                      onValueChange={field.onChange}
                      defaultValue={field.value}
                    >
                      <FormRadioCard>
                        <FormControl>
                          <FormRadioCardInput value="statuspage" />
                        </FormControl>
                        <Icon icon={StatuspageIcon} tone="foreground" />
                        <FormRadioCardLabel>
                          Atlassian Statuspage
                        </FormRadioCardLabel>
                      </FormRadioCard>
                      <FormRadioCard>
                        <FormControl>
                          <FormRadioCardInput value="betterstack" />
                        </FormControl>
                        <Icon icon={BetterstackIcon} tone="foreground" />
                        <FormRadioCardLabel>Better Stack</FormRadioCardLabel>
                      </FormRadioCard>
                      <FormRadioCard>
                        <FormControl>
                          <FormRadioCardInput value="instatus" />
                        </FormControl>
                        <Icon icon={InstatusIcon} tone="foreground" />
                        <FormRadioCardLabel>Instatus</FormRadioCardLabel>
                      </FormRadioCard>
                      <FormRadioCard>
                        <FormControl>
                          <FormRadioCardInput value="checkly" />
                        </FormControl>
                        <Icon icon={ChecklyIcon} tone="foreground" />
                        <FormRadioCardLabel>Checkly</FormRadioCardLabel>
                      </FormRadioCard>
                      <FormRadioCardsContact>
                        Missing a provider?
                      </FormRadioCardsContact>
                    </FormRadioCards>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </FormCardContent>
          {watchProvider ? (
            <>
              <FormCardSeparator />
              <FormCardContent grid="3">
                <FormField
                  control={form.control}
                  name="apiKey"
                  render={({ field }) => (
                    <FormCardItem span="sm:2">
                      <FormLabel>API key</FormLabel>
                      <FormControl>
                        <Input
                          type="password"
                          placeholder={
                            watchProvider === "betterstack"
                              ? "Bearer token"
                              : watchProvider === "instatus"
                                ? "Bearer API key"
                                : watchProvider === "checkly"
                                  ? "cu_xxxxxxxxxxxx"
                                  : "OAuth API key"
                          }
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                      <FormDescription>
                        {watchProvider === "betterstack"
                          ? "Your Better Stack API token. Found in Better Stack > API tokens."
                          : watchProvider === "instatus"
                            ? "Your Instatus API key. Found in your Instatus account under Settings > API."
                            : watchProvider === "checkly"
                              ? "Your Checkly API key. Found in Checkly > User Settings > API keys."
                              : "Your Statuspage API key. Found in your Statuspage account under Manage Account > API."}{" "}
                        <Link
                          href={
                            watchProvider === "betterstack"
                              ? "https://openstatus.dev/guides/migrate-from-betterstack"
                              : watchProvider === "instatus"
                                ? "https://openstatus.dev/guides/migrate-from-instatus"
                                : watchProvider === "checkly"
                                  ? "https://openstatus.dev/guides/migrate-from-checkly"
                                  : "https://openstatus.dev/guides/migrate-from-atlassian-statuspage"
                          }
                        >
                          Full migration guide.
                        </Link>
                      </FormDescription>
                    </FormCardItem>
                  )}
                />
                {watchProvider === "statuspage" ? (
                  <FormField
                    control={form.control}
                    name="statuspagePageId"
                    render={({ field }) => (
                      <FormCardItem span="sm:2">
                        <FormLabel>Page ID (optional)</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. abc123def456" {...field} />
                        </FormControl>
                        <FormDescription>
                          Import a specific page. Leave empty to import across
                          pages.
                        </FormDescription>
                      </FormCardItem>
                    )}
                  />
                ) : null}
                {watchProvider === "betterstack" ? (
                  <FormField
                    control={form.control}
                    name="betterstackStatusPageId"
                    render={({ field }) => (
                      <FormCardItem span="sm:2">
                        <FormLabel>Status page ID (optional)</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. 123456789" {...field} />
                        </FormControl>
                        <FormDescription>
                          Import a specific status page. Leave empty to use the
                          first available.
                        </FormDescription>
                      </FormCardItem>
                    )}
                  />
                ) : null}
                {watchProvider === "instatus" ? (
                  <FormField
                    control={form.control}
                    name="instatusPageId"
                    render={({ field }) => (
                      <FormCardItem span="sm:2">
                        <FormLabel>Page ID (optional)</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. clx1abc2def3" {...field} />
                        </FormControl>
                        <FormDescription>
                          Import a specific page. Leave empty to import all
                          pages.
                        </FormDescription>
                      </FormCardItem>
                    )}
                  />
                ) : null}
                {watchProvider === "checkly" ? (
                  <>
                    <FormField
                      control={form.control}
                      name="checklyAccountId"
                      render={({ field }) => (
                        <FormCardItem span="sm:2">
                          <FormLabel>Account ID</FormLabel>
                          <FormControl>
                            <Input placeholder="e.g. 1a2b3c4d-..." {...field} />
                          </FormControl>
                          <FormMessage />
                          <FormDescription>
                            Your Checkly account ID. Found in Checkly under
                            Account Settings &gt; General.
                          </FormDescription>
                        </FormCardItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="checklyStatusPageId"
                      render={({ field }) => (
                        <FormCardItem span="sm:2">
                          <FormLabel>Status page ID (optional)</FormLabel>
                          <FormControl>
                            <Input placeholder="e.g. 1a2b3c4d-..." {...field} />
                          </FormControl>
                          <FormDescription>
                            Import a specific status page. Leave empty to use
                            the first available.
                          </FormDescription>
                        </FormCardItem>
                      )}
                    />
                  </>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  onClick={runPreview}
                  disabled={previewMutation.isPending}
                >
                  {previewMutation.isPending
                    ? "Loading preview..."
                    : "Preview import"}
                </Button>
              </FormCardContent>
            </>
          ) : null}
          {previewMutation.data ? (
            <>
              <FormCardSeparator />
              <FormCardContent grid="1">
                <Stack gap="2">
                  <FormLabel>Preview</FormLabel>
                  <Stack direction="row" wrap gap="2">
                    {Object.entries(PHASE_LABELS).map(([key, label]) => {
                      const count = getPhaseCount(previewMutation.data, key);
                      if (count === 0) return null;
                      return (
                        <Badge key={key} variant="secondary">
                          {label}: {count}
                        </Badge>
                      );
                    })}
                  </Stack>
                </Stack>
                {previewMutation.data.errors.length > 0 ? (
                  <Note
                    color={
                      previewMutation.data.status === "failed"
                        ? "error"
                        : "warning"
                    }
                    size="sm"
                  >
                    <Warning />
                    <Text as="p" size="sm">
                      {previewMutation.data.errors.join(" ")}
                    </Text>
                  </Note>
                ) : null}
                {watchProvider === "betterstack" ||
                watchProvider === "checkly" ? (
                  <FormField
                    control={form.control}
                    name="includeMonitors"
                    render={({ field }) => (
                      <FormCardItem layout="row">
                        <Stack gap="0.5">
                          <FormLabel>Monitors</FormLabel>
                          <FormDescription>
                            Import monitors with their URL, frequency, and
                            regions.
                          </FormDescription>
                        </Stack>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                      </FormCardItem>
                    )}
                  />
                ) : null}
                <FormField
                  control={form.control}
                  name="includeStatusReports"
                  render={({ field }) => (
                    <FormCardItem layout="row">
                      <Stack gap="0.5">
                        <FormLabel>Status reports & maintenances</FormLabel>
                        <FormDescription>
                          Import incidents as status reports and scheduled
                          maintenances.
                        </FormDescription>
                      </Stack>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                      </FormControl>
                    </FormCardItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="includeComponents"
                  render={({ field }) => (
                    <FormCardItem layout="row">
                      <Stack gap="0.5">
                        <FormLabel>Components</FormLabel>
                        <FormDescription>
                          Import components and groups.
                        </FormDescription>
                      </Stack>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                      </FormControl>
                    </FormCardItem>
                  )}
                />
                {watchProvider !== "betterstack" &&
                watchProvider !== "checkly" ? (
                  <FormField
                    control={form.control}
                    name="includeSubscribers"
                    render={({ field }) => (
                      <FormCardItem layout="row">
                        <Stack gap="0.5">
                          <FormLabel>Subscribers</FormLabel>
                          <FormDescription>
                            Import email subscribers.
                          </FormDescription>
                        </Stack>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                      </FormCardItem>
                    )}
                  />
                ) : null}
              </FormCardContent>
            </>
          ) : null}
          <FormCardFooter>
            <Button
              size="sm"
              type="submit"
              disabled={isPending || !canImport(previewMutation.data)}
            >
              {isPending ? "Importing..." : "Import"}
            </Button>
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
