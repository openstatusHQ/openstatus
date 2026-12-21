"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  dnsRecords,
  headerAssertion,
  jsonBodyAssertion,
  numberCompareDictionary,
  recordAssertion,
  recordCompareDictionary,
  statusAssertion,
  stringCompareDictionary,
  textBodyAssertion,
} from "@openstatus/assertions";
import {
  grpcTlsModes,
  monitorMethods,
} from "@openstatus/db/src/schema/monitors/constants";
import {
  Add,
  Api,
  Close,
  Globe,
  Network,
  Schedule,
  Server,
  Speed,
  Warning,
} from "@openstatus/icons";
import { Grid, GridItem } from "@openstatus/ui/components/custom/grid";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  VariableInput,
  VariableTextarea,
} from "@openstatus/ui/components/custom/variable-suggestions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@openstatus/ui/components/ui/alert-dialog";
import { Button } from "@openstatus/ui/components/ui/button";
import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import {
  HEARTBEAT_GRACE_RANGE,
  HEARTBEAT_PERIOD_RANGE,
  hasVariable,
  headerPairSchema,
} from "@openstatus/utils";
import { useQuery } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import { useEffect, useState, useTransition } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Link } from "@/components/common/link/link";
import { Note } from "@/components/common/note/note";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardSeparator,
  FormCardTitle,
} from "@/components/content/form/card";
import {
  FormCardItem,
  FormRoot,
  SelectTriggerFull,
} from "@/components/content/form/layout";
import {
  ErrorOutput,
  FormItemPlaced,
  LineBreak,
  SelectTriggerCompact,
} from "@/components/content/form/monitor";
import {
  FormCheckLine,
  FormCheckLineItem,
  FormHint,
  FormHintList,
  FormRadioCard,
  FormRadioCardInput,
  FormRadioCardLabel,
  FormRadioCards,
  FormRadioCardsContact,
} from "@/components/content/form/parts";
import { variableSuggestions } from "@/lib/environment-variable-suggestions";
import {
  type MonitorVariableWarnings,
  monitorVariableWarnings,
} from "@/lib/environment-variable-warnings";
import { useTRPC } from "@/lib/trpc/client";

import { HeartbeatDurationInput } from "./heartbeat-duration-input";

const TYPES = ["http", "tcp", "dns", "icmp", "grpc", "heartbeat"] as const;
const GRPC_TLS_LABELS = {
  tls: "TLS (verify certificate)",
  tls_insecure: "TLS (skip verification)",
  plaintext: "Plaintext (h2c)",
} as const;
const HTTP_ASSERTION_TYPES = ["status", "header", "textBody"] as const;
const DNS_ASSERTION_TYPES = dnsRecords;

const heartbeatPeriodSchema = z
  .number({ error: "Period is required" })
  .int()
  .min(HEARTBEAT_PERIOD_RANGE.min, "At least 1 minute")
  .max(HEARTBEAT_PERIOD_RANGE.max, "At most 30 days");
const heartbeatGraceSchema = z
  .number({ error: "Grace period is required" })
  .int()
  .min(HEARTBEAT_GRACE_RANGE.min, "At least 1 minute")
  .max(HEARTBEAT_GRACE_RANGE.max, "At most 7 days");

const schema = z
  .object({
    name: z.string().trim().min(1, "Name is required"),
    type: z.enum(TYPES),
    method: z.enum(monitorMethods),
    url: z.string(),
    headers: z.array(headerPairSchema),
    active: z.boolean().prefault(true),
    assertions: z.array(
      z.discriminatedUnion("type", [
        statusAssertion,
        headerAssertion,
        textBodyAssertion,
        jsonBodyAssertion,
        recordAssertion,
      ]),
    ),
    body: z.string().optional(),
    grpcService: z.string().optional(),
    grpcTls: z.enum(grpcTlsModes).prefault("tls"),
    skipCheck: z.boolean().prefault(false),
    saveCheck: z.boolean().prefault(false),
    heartbeatPeriod: z.number().optional(),
    heartbeatGrace: z.number().optional(),
  })
  .superRefine((values, ctx) => {
    if (values.type !== "heartbeat") {
      if (values.url.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["url"],
          message: "URL is required",
        });
      } else if (
        values.type === "http" &&
        !hasVariable(values.url) &&
        !z.url().safeParse(values.url).success
      ) {
        // the field is type="text", so the browser no longer checks it
        ctx.addIssue({
          code: "custom",
          path: ["url"],
          message: "Please enter a valid URL",
        });
      }
      return;
    }
    for (const [key, rule] of [
      ["heartbeatPeriod", heartbeatPeriodSchema],
      ["heartbeatGrace", heartbeatGraceSchema],
    ] as const) {
      const result = rule.safeParse(values[key]);
      if (!result.success) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: result.error.issues[0]?.message ?? "Invalid value",
        });
      }
    }
  });

type FormValues = z.input<typeof schema>;

// a new tab, so a half-filled monitor form is not left behind
function VariablesLink() {
  return (
    <Link href="/environment-variables" target="_blank" rel="noreferrer">
      environment variable
    </Link>
  );
}

function CreateVariableLink() {
  return (
    <Link href="/environment-variables" target="_blank" rel="noreferrer">
      Create an environment variable
    </Link>
  );
}

function VariableHint() {
  return (
    <FormDescription>
      Use {"{{KEY}}"} to insert an <VariablesLink />.
    </FormDescription>
  );
}

function KeyList({ keys }: { keys: string[] }) {
  return keys.map((key, index) => (
    <Text key={key} tone="foreground" font="mono">
      {index > 0 ? ", " : null}
      {`{{${key}}}`}
    </Text>
  ));
}

function VariableWarning({ warnings }: { warnings: MonitorVariableWarnings }) {
  if (!warnings.unknown.length && !warnings.unsafeHeader.length) return null;
  return (
    <>
      <FormCardSeparator />
      <FormCardContent grid="1">
        {warnings.unknown.length ? (
          <Note color="warning" size="sm" id="monitor-variable-unknown">
            <Warning />
            <Text>
              <KeyList keys={warnings.unknown} />{" "}
              {warnings.unknown.length === 1 ? "is not" : "are not"} an{" "}
              <VariablesLink /> in this workspace and will be sent as written.
            </Text>
          </Note>
        ) : null}
        {warnings.unsafeHeader.length ? (
          <Note color="warning" size="sm" id="monitor-variable-unsafe-header">
            <Warning />
            <Text>
              <KeyList keys={warnings.unsafeHeader} />{" "}
              {warnings.unsafeHeader.length === 1 ? "contains" : "contain"} a
              line break or another control character, so a header keeps it as
              written.
            </Text>
          </Note>
        ) : null}
      </FormCardContent>
    </>
  );
}

export function FormGeneral({
  defaultValues,
  disabled,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
  disabled?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? {
      active: true,
      name: "",
      type: undefined,
      method: "GET",
      url: "",
      headers: [],
      body: "",
      assertions: [],
      grpcService: "",
      grpcTls: "tls",
      skipCheck: false,
      saveCheck: false,
      heartbeatPeriod: 3_600,
      heartbeatGrace: 300,
    },
  });
  // Stable row ids so removing a row remounts the shifted controllers.
  const {
    fields: headerFields,
    append: appendHeader,
    remove: removeHeader,
  } = useFieldArray({ control: form.control, name: "headers" });
  const {
    fields: assertionFields,
    append: appendAssertion,
    remove: removeAssertion,
  } = useFieldArray({ control: form.control, name: "assertions" });
  const [isPending, startTransition] = useTransition();
  const watchType = form.watch("type");
  const watchMethod = form.watch("method");
  const trpc = useTRPC();
  const { data: variables, isLoading: variablesLoading } = useQuery(
    trpc.environmentVariable.list.queryOptions(),
  );
  const variableProps = {
    suggestions: variableSuggestions(variables),
    loading: variablesLoading,
    emptyFooter: <CreateVariableLink />,
  };
  const variableWarnings = monitorVariableWarnings(
    {
      type: watchType,
      method: watchMethod,
      url: form.watch("url"),
      headers: form.watch("headers"),
      body: form.watch("body"),
    },
    variables,
  );
  // Each type has its own reference page; only http and dns support assertions.
  const referenceUrl = `https://www.openstatus.dev/docs/reference/${watchType ?? "http"}-monitor/`;
  const hasAssertions = watchType === "http" || watchType === "dns";
  const isHeartbeat = watchType === "heartbeat";
  const typeOptions = [
    { value: "http", icon: Globe, label: "HTTP" },
    { value: "tcp", icon: Network, label: "TCP" },
    { value: "dns", icon: Server, label: "DNS" },
    { value: "icmp", icon: Speed, label: "ICMP" },
    { value: "grpc", icon: Api, label: "gRPC" },
    { value: "heartbeat", icon: Schedule, label: "Heartbeat" },
  ];

  useEffect(() => {
    // NOTE: reset form when type changes
    if (watchType && !defaultValues) {
      form.setValue("assertions", []);
      form.setValue("body", "");
      form.setValue("headers", []);
      form.setValue("method", "GET");
      form.setValue("url", "");
    }
  }, [watchType, defaultValues, form]);

  function submitAction(values: FormValues) {
    if (isPending || disabled) return;

    // Validate assertions based on type
    for (let i = 0; i < values.assertions.length; i++) {
      const assertion = values.assertions[i];

      if (assertion.type === "status") {
        if (typeof assertion.target !== "number" || assertion.target <= 0) {
          form.setError(`assertions.${i}.target`, {
            message: "Status target must be a positive number",
          });
          return;
        }
      } else if (assertion.type === "header") {
        if (!assertion.key || assertion.key.trim() === "") {
          form.setError(`assertions.${i}.key`, {
            message: "Header key is required",
          });
          return;
        }
        if (!assertion.target || assertion.target.trim() === "") {
          form.setError(`assertions.${i}.target`, {
            message: "Header target is required",
          });
          return;
        }
      } else if (assertion.type === "textBody") {
        if (!assertion.target || assertion.target.trim() === "") {
          form.setError(`assertions.${i}.target`, {
            message: "Body target is required",
          });
          return;
        }
      } else if (assertion.type === "dnsRecord") {
        if (!assertion.key || assertion.key.trim() === "") {
          form.setError(`assertions.${i}.key`, {
            message: "DNS record key is required",
          });
          return;
        }
        if (!assertion.target || assertion.target.trim() === "") {
          form.setError(`assertions.${i}.target`, {
            message: "DNS record target is required",
          });
          return;
        }
      }
    }

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Saving...",
          success: "Saved",
          error: (error) => {
            if (isTRPCClientError(error)) {
              setError(error.message);
              return error.message;
            }
            return "Failed to save";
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
      <FormRoot
        layout="none"
        onSubmit={form.handleSubmit(submitAction)}
        {...props}
      >
        <FormCard id="monitor-configuration">
          <FormCardHeader>
            <FormCardTitle>Monitor Configuration</FormCardTitle>
            <FormCardDescription>
              Configure your monitor settings and endpoints.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent grid="3">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormCardItem span="sm:2">
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input placeholder="OpenStatus API" {...field} />
                  </FormControl>
                  <FormMessage />
                  <FormDescription>
                    Internal name to identify the monitor in the dashboard.
                  </FormDescription>
                </FormCardItem>
              )}
            />
            <FormField
              control={form.control}
              name="active"
              render={({ field }) => (
                <FormCheckLineItem>
                  <FormCheckLine>
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                    <FormLabel>Active</FormLabel>
                  </FormCheckLine>
                  <FormDescription>Uncheck to pause checks.</FormDescription>
                </FormCheckLineItem>
              )}
            />
          </FormCardContent>
          <FormCardSeparator />
          <FormCardContent>
            <FormField
              control={form.control}
              name="type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Monitoring Type</FormLabel>
                  <FormControl>
                    <FormRadioCards
                      cols="6"
                      onValueChange={field.onChange}
                      defaultValue={field.value}
                      disabled={!!defaultValues?.type}
                    >
                      {typeOptions.map((type) => {
                        return (
                          <Tooltip key={type.value}>
                            <TooltipTrigger asChild>
                              <FormRadioCard
                                dimmed={
                                  !!defaultValues &&
                                  defaultValues.type !== type.value
                                }
                              >
                                <FormControl>
                                  <FormRadioCardInput
                                    value={type.value}
                                    disabled={!!defaultValues?.type}
                                  />
                                </FormControl>
                                <Icon icon={type.icon} tone="muted" />
                                <FormRadioCardLabel>
                                  {type.label}
                                </FormRadioCardLabel>
                              </FormRadioCard>
                            </TooltipTrigger>
                            <TooltipContent>
                              Monitor type cannot be changed after creation.
                            </TooltipContent>
                          </Tooltip>
                        );
                      })}
                      <FormRadioCardsContact>
                        Missing a type?
                      </FormRadioCardsContact>
                    </FormRadioCards>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </FormCardContent>
          {watchType ? <FormCardSeparator /> : null}
          {watchType === "http" && (
            <>
              <FormCardContent grid="fixed-4">
                <GridItem span="1">
                  <FormField
                    control={form.control}
                    name="method"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Method</FormLabel>
                        <Select
                          onValueChange={field.onChange}
                          defaultValue={field.value}
                        >
                          <FormControl>
                            <SelectTriggerFull>
                              <SelectValue placeholder="Select a method" />
                            </SelectTriggerFull>
                          </FormControl>
                          <SelectContent>
                            {monitorMethods.map((method) => (
                              <SelectItem key={method} value={method}>
                                {method}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </GridItem>
                <GridItem span="3">
                  <FormField
                    control={form.control}
                    name="url"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>URL</FormLabel>
                        <FormControl>
                          <VariableInput
                            placeholder="https://openstatus.dev"
                            // always text: a type that flips to "text" once a placeholder exists resets the caret mid-edit
                            inputMode="url"
                            {...variableProps}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                        <VariableHint />
                      </FormItem>
                    )}
                  />
                </GridItem>
                <FormCardItem span="full">
                  <FormLabel>Request Headers</FormLabel>
                  {headerFields.map((row, index) => (
                    <Grid key={row.id} cols={{ sm: "5" }} gap="2">
                      <FormField
                        control={form.control}
                        name={`headers.${index}.key`}
                        render={({ field }) => (
                          <FormCardItem span="2">
                            <FormControl>
                              <Input placeholder="Key" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormCardItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`headers.${index}.value`}
                        render={({ field }) => (
                          <FormCardItem span="2">
                            <FormControl>
                              <VariableInput
                                placeholder="Value"
                                {...variableProps}
                                {...field}
                              />
                            </FormControl>
                          </FormCardItem>
                        )}
                      />
                      <Button
                        size="icon"
                        variant="ghost"
                        type="button"
                        aria-label="Remove header"
                        onClick={() => removeHeader(index)}
                      >
                        <Close />
                      </Button>
                    </Grid>
                  ))}
                  <Stack direction="row">
                    <Button
                      size="sm"
                      variant="outline"
                      type="button"
                      onClick={() => appendHeader({ key: "", value: "" })}
                    >
                      <Add />
                      Add Header
                    </Button>
                  </Stack>
                  <VariableHint />
                </FormCardItem>
                {["POST", "PUT", "PATCH", "DELETE"].includes(watchMethod) && (
                  <FormField
                    control={form.control}
                    name="body"
                    render={({ field }) => (
                      <FormCardItem span="full">
                        <FormLabel>Body</FormLabel>
                        <FormControl>
                          <VariableTextarea {...variableProps} {...field} />
                        </FormControl>
                        <FormDescription>
                          Write your payload. Use {"{{KEY}}"} to insert an{" "}
                          <VariablesLink />.
                        </FormDescription>
                        <FormMessage />
                      </FormCardItem>
                    )}
                  />
                )}
              </FormCardContent>
              <FormCardSeparator />
              <FormCardContent>
                <FormCardItem span="full">
                  <FormLabel>Assertions</FormLabel>
                  <FormDescription>
                    Validate the response to ensure your service is working as
                    expected. <LineBreak />
                    Add body, header, or status assertions.
                  </FormDescription>
                  {assertionFields.map((assertion, index) => (
                    <Grid key={assertion.id} cols={{ sm: "6" }} gap="2">
                      <FormField
                        control={form.control}
                        name={`assertions.${index}.type`}
                        render={({ field }) => (
                          <FormItem>
                            <Select
                              value={field.value}
                              onValueChange={field.onChange}
                              disabled={true}
                            >
                              <SelectTriggerFull
                                aria-invalid={
                                  !!form.formState.errors.assertions?.[index]
                                    ?.type
                                }
                              >
                                <SelectValue placeholder="Select type" />
                              </SelectTriggerFull>
                              <SelectContent>
                                {HTTP_ASSERTION_TYPES.map((type) => (
                                  <SelectItem key={type} value={type}>
                                    {type}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`assertions.${index}.compare`}
                        render={({ field }) => (
                          <FormItem>
                            <Select
                              value={field.value}
                              onValueChange={field.onChange}
                            >
                              <SelectTriggerCompact>
                                <SelectValue placeholder="Select compare" />
                              </SelectTriggerCompact>
                              <SelectContent>
                                {assertion.type === "status"
                                  ? Object.entries(numberCompareDictionary).map(
                                      ([key, value]) => (
                                        <SelectItem key={key} value={key}>
                                          {value}
                                        </SelectItem>
                                      ),
                                    )
                                  : Object.entries(stringCompareDictionary).map(
                                      ([key, value]) => (
                                        <SelectItem key={key} value={key}>
                                          {value}
                                        </SelectItem>
                                      ),
                                    )}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      {assertion.type === "header" && (
                        <FormField
                          control={form.control}
                          name={`assertions.${index}.key`}
                          render={({ field }) => (
                            <FormItem>
                              <Input
                                placeholder="Header key"
                                {...field}
                                value={field.value as string}
                              />
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      )}
                      <FormField
                        control={form.control}
                        name={`assertions.${index}.target`}
                        render={({ field }) => (
                          <FormItem>
                            <Input
                              placeholder="Target value"
                              type={
                                assertion.type === "status" ? "number" : "text"
                              }
                              {...field}
                              value={field.value?.toString() || ""}
                              onChange={(e) => {
                                const value =
                                  assertion.type === "status"
                                    ? Number.parseInt(e.target.value) || 0
                                    : e.target.value;
                                field.onChange(value);
                              }}
                            />
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <Button
                        size="icon"
                        variant="ghost"
                        type="button"
                        onClick={() => removeAssertion(index)}
                      >
                        <Close />
                      </Button>
                    </Grid>
                  ))}
                  <Stack direction="row" wrap gap="2">
                    <Button
                      size="sm"
                      variant="outline"
                      type="button"
                      onClick={() =>
                        appendAssertion({
                          type: "status",
                          version: "v1",
                          compare: "eq",
                          target: 200,
                        })
                      }
                    >
                      <Add />
                      Add Status Assertion
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      type="button"
                      onClick={() =>
                        appendAssertion({
                          type: "header",
                          version: "v1",
                          compare: "eq",
                          key: "",
                          target: "",
                        })
                      }
                    >
                      <Add />
                      Add Header Assertion
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      type="button"
                      onClick={() =>
                        appendAssertion({
                          type: "textBody",
                          version: "v1",
                          compare: "eq",
                          target: "",
                        })
                      }
                    >
                      <Add />
                      Add Body Assertion
                    </Button>
                  </Stack>
                </FormCardItem>
              </FormCardContent>
            </>
          )}
          {watchType === "tcp" && (
            <FormCardContent grid="3">
              <FormField
                control={form.control}
                name="url"
                render={({ field }) => (
                  <FormCardItem span="sm:2">
                    <FormLabel>Host:Port</FormLabel>
                    <FormControl>
                      <VariableInput
                        placeholder="127.0.0.0.1:8080"
                        {...variableProps}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                    <FormDescription>
                      The input supports both IPv4 addresses and IPv6 addresses.
                    </FormDescription>
                    <VariableHint />
                  </FormCardItem>
                )}
              />
              <FormHint>
                Examples:
                <FormHintList>
                  <Text as="li">
                    Domain:{" "}
                    <Text tone="foreground" font="mono">
                      openstatus.dev:443
                    </Text>
                  </Text>
                  <Text as="li">
                    IPv4:{" "}
                    <Text tone="foreground" font="mono">
                      192.168.1.1:443
                    </Text>
                  </Text>
                  <Text as="li">
                    IPv6:{" "}
                    <Text tone="foreground" font="mono">
                      [2001:db8:85a3:8d3:1319:8a2e:370:7348]:443
                    </Text>
                  </Text>
                </FormHintList>
              </FormHint>
            </FormCardContent>
          )}
          {watchType === "heartbeat" && (
            <FormCardContent grid="2">
              <FormField
                control={form.control}
                name="heartbeatPeriod"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Expected every</FormLabel>
                    <FormControl>
                      <HeartbeatDurationInput
                        value={field.value}
                        onChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                    <FormDescription>The schedule of your job.</FormDescription>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="heartbeatGrace"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Grace period</FormLabel>
                    <FormControl>
                      <HeartbeatDurationInput
                        value={field.value}
                        onChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                    <FormDescription>
                      Extra time before a late ping counts as missed.
                    </FormDescription>
                  </FormItem>
                )}
              />
              {defaultValues?.type ? null : (
                <FormHint>
                  Your job pings a unique URL when it finishes. You get it right
                  after creating the monitor. Alerts start after the first ping.
                </FormHint>
              )}
            </FormCardContent>
          )}
          {watchType === "icmp" && (
            <FormCardContent grid="3">
              <FormField
                control={form.control}
                name="url"
                render={({ field }) => (
                  <FormCardItem span="sm:2">
                    <FormLabel>Host</FormLabel>
                    <FormControl>
                      <VariableInput
                        placeholder="1.1.1.1"
                        {...variableProps}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                    <FormDescription>
                      The host to ping. Supports a domain, IPv4, or IPv6 address
                      (no port).
                    </FormDescription>
                    <VariableHint />
                  </FormCardItem>
                )}
              />
              <FormHint>
                Examples:
                <FormHintList>
                  <Text as="li">
                    Domain:{" "}
                    <Text tone="foreground" font="mono">
                      openstatus.dev
                    </Text>
                  </Text>
                  <Text as="li">
                    IPv4:{" "}
                    <Text tone="foreground" font="mono">
                      1.1.1.1
                    </Text>
                  </Text>
                  <Text as="li">
                    IPv6:{" "}
                    <Text tone="foreground" font="mono">
                      2001:4860:4860::8888
                    </Text>
                  </Text>
                </FormHintList>
              </FormHint>
            </FormCardContent>
          )}
          {watchType === "grpc" && (
            <FormCardContent grid="3">
              <FormField
                control={form.control}
                name="url"
                render={({ field }) => (
                  <FormCardItem span="sm:2">
                    <FormLabel>Host:Port</FormLabel>
                    <FormControl>
                      <VariableInput
                        placeholder="api.example.com:443"
                        {...variableProps}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                    <FormDescription>
                      The gRPC target. A port is required; bracket IPv6
                      addresses.
                    </FormDescription>
                    <VariableHint />
                  </FormCardItem>
                )}
              />
              <FormField
                control={form.control}
                name="grpcTls"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>TLS</FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      value={field.value ?? "tls"}
                    >
                      <FormControl>
                        <SelectTriggerFull>
                          <SelectValue />
                        </SelectTriggerFull>
                      </FormControl>
                      <SelectContent>
                        {grpcTlsModes.map((mode) => (
                          <SelectItem key={mode} value={mode}>
                            {GRPC_TLS_LABELS[mode]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="grpcService"
                render={({ field }) => (
                  <FormCardItem span="full">
                    <FormLabel>Service</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="checkout.v1.CheckoutService"
                        {...field}
                        value={field.value ?? ""}
                      />
                    </FormControl>
                    <FormMessage />
                    <FormDescription>
                      The service name passed to grpc.health.v1.Health/Check.
                      Leave empty to check overall server health. This is a
                      service name, not a method path: entering
                      grpc.health.v1.Health itself returns SERVICE_UNKNOWN.
                    </FormDescription>
                  </FormCardItem>
                )}
              />
              <FormCardItem span="full">
                <FormLabel>Metadata</FormLabel>
                {headerFields.map((row, index) => (
                  <Grid key={row.id} cols={{ sm: "5" }} gap="2">
                    <FormField
                      control={form.control}
                      name={`headers.${index}.key`}
                      render={({ field }) => (
                        <FormCardItem span="2">
                          <FormControl>
                            <Input placeholder="Key" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormCardItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`headers.${index}.value`}
                      render={({ field }) => (
                        <FormCardItem span="2">
                          <FormControl>
                            <VariableInput
                              placeholder="Value"
                              {...variableProps}
                              {...field}
                            />
                          </FormControl>
                        </FormCardItem>
                      )}
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      type="button"
                      aria-label="Remove header"
                      onClick={() => removeHeader(index)}
                    >
                      <Close />
                    </Button>
                  </Grid>
                ))}
                <Stack direction="row">
                  <Button
                    size="sm"
                    variant="outline"
                    type="button"
                    onClick={() => appendHeader({ key: "", value: "" })}
                  >
                    <Add />
                    Add Metadata
                  </Button>
                </Stack>
                <FormDescription>
                  Sent with the health check request, commonly for
                  authentication. Use {"{{KEY}}"} in a value to insert an{" "}
                  <VariablesLink />.
                </FormDescription>
              </FormCardItem>
            </FormCardContent>
          )}
          {watchType === "dns" && (
            <>
              <FormCardContent grid="3">
                <FormField
                  control={form.control}
                  name="url"
                  render={({ field }) => (
                    <FormCardItem span="sm:2">
                      <FormLabel>URI</FormLabel>
                      <FormControl>
                        <VariableInput
                          placeholder="openstatus.dev"
                          {...variableProps}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                      <FormDescription>
                        The input supports both domain names and URIs.
                      </FormDescription>
                      <VariableHint />
                    </FormCardItem>
                  )}
                />
              </FormCardContent>
              <FormCardSeparator />
              <FormCardContent>
                <FormCardItem span="full">
                  <FormLabel>Assertions</FormLabel>
                  <FormDescription>
                    Validate the response to ensure your service is working as
                    expected. <LineBreak />
                    Add DNS record assertions.
                  </FormDescription>
                  {assertionFields.map((assertion, index) => (
                    <Grid key={assertion.id} cols={{ sm: "6" }} gap="2">
                      <FormField
                        control={form.control}
                        name={`assertions.${index}.type`}
                        defaultValue={"dnsRecord"}
                        render={({ field }) => (
                          <FormItemPlaced placement="hidden">
                            <Select
                              value={field.value}
                              onValueChange={field.onChange}
                              disabled
                            >
                              <SelectTriggerFull>
                                <SelectValue placeholder="Select type" />
                              </SelectTriggerFull>
                            </Select>
                          </FormItemPlaced>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`assertions.${index}.key`}
                        render={({ field }) => (
                          <FormItem>
                            <Select
                              value={field.value as string}
                              onValueChange={field.onChange}
                            >
                              <SelectTriggerFull
                                aria-invalid={
                                  !!form.formState.errors.assertions?.[index]
                                    ?.type
                                }
                              >
                                <SelectValue placeholder="Select type" />
                              </SelectTriggerFull>
                              <SelectContent>
                                {DNS_ASSERTION_TYPES.map((type) => (
                                  <SelectItem key={type} value={type}>
                                    {type}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`assertions.${index}.compare`}
                        render={({ field }) => (
                          <FormItem>
                            <Select
                              value={field.value}
                              onValueChange={field.onChange}
                            >
                              <SelectTriggerCompact>
                                <SelectValue placeholder="Select compare" />
                              </SelectTriggerCompact>
                              <SelectContent>
                                {Object.entries(recordCompareDictionary).map(
                                  ([key, value]) => (
                                    <SelectItem key={key} value={key}>
                                      {value}
                                    </SelectItem>
                                  ),
                                )}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      {assertion.type === "header" && (
                        <FormField
                          control={form.control}
                          name={`assertions.${index}.key`}
                          render={({ field }) => (
                            <FormItem>
                              <Input
                                placeholder="Header key"
                                {...field}
                                value={field.value as string}
                              />
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      )}
                      <FormField
                        control={form.control}
                        name={`assertions.${index}.target`}
                        render={({ field }) => (
                          <FormItem>
                            <Input
                              placeholder="Target value"
                              type={
                                assertion.type === "status" ? "number" : "text"
                              }
                              {...field}
                              value={field.value?.toString() || ""}
                              onChange={(e) => {
                                const value =
                                  assertion.type === "status"
                                    ? Number.parseInt(e.target.value) || 0
                                    : e.target.value;
                                field.onChange(value);
                              }}
                            />
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <Button
                        size="icon"
                        variant="ghost"
                        type="button"
                        onClick={() => removeAssertion(index)}
                      >
                        <Close />
                      </Button>
                    </Grid>
                  ))}
                  <Stack direction="row" wrap gap="2">
                    <Button
                      size="sm"
                      variant="outline"
                      type="button"
                      onClick={() =>
                        appendAssertion({
                          type: "dnsRecord",
                          version: "v1",
                          compare: "eq",
                          key: "A",
                          target: "",
                        })
                      }
                    >
                      <Add />
                      Add DNS Record Assertion
                    </Button>
                  </Stack>
                </FormCardItem>
              </FormCardContent>
            </>
          )}
          <VariableWarning warnings={variableWarnings} />
          <FormCardFooter>
            <FormCardFooterInfo>
              Learn more about{" "}
              <Link href={referenceUrl} rel="noreferrer" target="_blank">
                Monitor Type
              </Link>
              {hasAssertions && (
                <>
                  {" "}
                  and{" "}
                  <Link
                    href={`${referenceUrl}#assertions`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    Assertions
                  </Link>
                </>
              )}
              .
              {isHeartbeat
                ? " openstatus never calls your job: it waits for its pings."
                : " We test your endpoint before saving the monitor."}
            </FormCardFooterInfo>
            <Button type="submit" disabled={isPending || disabled}>
              {isPending ? "Submitting..." : "Submit"}
            </Button>
          </FormCardFooter>
        </FormCard>
        <AlertDialog open={!!error} onOpenChange={() => setError(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Still save?</AlertDialogTitle>
              <AlertDialogDescription>
                It seems like the endpoint is not reachable or the assertions
                failed. Do you want to save the monitor anyway?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <ErrorOutput>{error}</ErrorOutput>
            <AlertDialogFooter>
              <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
              <AlertDialogAction
                type="button"
                onClick={async (e) => {
                  e.preventDefault();
                  form.setValue("skipCheck", true);
                  form.handleSubmit(submitAction)();
                  form.setValue("skipCheck", false);
                  setError(null);
                }}
                disabled={isPending}
              >
                Save
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </FormRoot>
    </Form>
  );
}
