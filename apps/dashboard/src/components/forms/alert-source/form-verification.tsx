"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  alertSourceDecode,
  alertSourceVerifyEncoding,
  alertSourceVerifyMode,
} from "@openstatus/db/src/schema/alerts/constants";
import { alertSourceVerifySchema } from "@openstatus/db/src/schema/alerts/native";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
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
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardHeader,
  FormCardSeparator,
  FormCardTitle,
} from "@/components/content/form/card";
import { InputMono } from "@/components/content/form/fields";
import {
  FormCardItem,
  FormRoot,
  SelectTriggerFull,
} from "@/components/content/form/layout";
import { errorMessage } from "@/lib/trpc/error";

type VerifyMode = (typeof alertSourceVerifyMode)[number];

const headerSchema = alertSourceVerifySchema.shape.header.unwrap();

// mirrors the service's `signingSecret` rule
const OWN_SECRET_MIN = 8;
const OWN_SECRET_MAX = 256;

const schema = z
  .object({
    decode: z.enum(alertSourceDecode),
    mode: z.enum(alertSourceVerifyMode),
    header: z.string().trim(),
    encoding: z.enum(alertSourceVerifyEncoding),
    ownSecret: z.string().trim().max(OWN_SECRET_MAX),
  })
  .superRefine((values, ctx) => {
    if (values.mode !== "token") {
      const header = headerSchema.safeParse(values.header);
      if (!values.header || !header.success) {
        ctx.addIssue({
          code: "custom",
          path: ["header"],
          message: values.header
            ? (header.error?.issues[0]?.message ?? "Invalid header name.")
            : "A header name is required.",
        });
      }
    }
    if (values.ownSecret && values.ownSecret.length < OWN_SECRET_MIN) {
      ctx.addIssue({
        code: "custom",
        path: ["ownSecret"],
        message: `A secret is at least ${OWN_SECRET_MIN} characters.`,
      });
    }
  });

export type FormValues = z.infer<typeof schema>;

const modeLabel = {
  token: "URL token only",
  header: "Static header",
  hmac: "HMAC-SHA256 signature",
} as const satisfies Record<VerifyMode, string>;

const modeDescription = {
  token: "Only the token in the URL is checked.",
  header: "The header must carry the signing secret.",
  hmac: "The header carries an HMAC-SHA256 of the raw body, keyed with the signing secret.",
} as const satisfies Record<VerifyMode, string>;

const decodeLabel = {
  json: "JSON",
  form: "Form",
} as const satisfies Record<(typeof alertSourceDecode)[number], string>;

/** How a request proves it is genuine; a preset (`editable` false) fixes the method and sets only its secret. */
export function FormVerification({
  editable,
  description,
  hasSecret,
  defaultValues,
  onSubmit,
}: {
  editable: boolean;
  description: string;
  hasSecret: boolean;
  defaultValues: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const [isPending, startTransition] = useTransition();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  });
  const mode = form.watch("mode");
  const ownSecret = form.watch("ownSecret");
  const signs = mode !== "token";

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Saving...",
          success: "Saved",
          error: (error) => errorMessage(error, "Failed to save"),
        });
        await promise;
        form.reset({ ...values, ownSecret: "" });
      } catch (error) {
        console.error(error);
      }
    });
  }

  return (
    <Form {...form}>
      <FormRoot layout="none" onSubmit={form.handleSubmit(submitAction)}>
        <FormCard id="verification">
          <FormCardHeader>
            <FormCardTitle>Verification</FormCardTitle>
            <FormCardDescription>{description}</FormCardDescription>
          </FormCardHeader>
          <FormCardSeparator />
          {editable ? (
            <FormCardContent grid="2">
              <FormField
                control={form.control}
                name="decode"
                render={({ field }) => (
                  <FormCardItem>
                    <FormLabel>Body format</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTriggerFull>
                          <SelectValue />
                        </SelectTriggerFull>
                      </FormControl>
                      <SelectContent>
                        {alertSourceDecode.map((decode) => (
                          <SelectItem key={decode} value={decode}>
                            {decodeLabel[decode]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      How the mapping reads the request body.
                    </FormDescription>
                    <FormMessage />
                  </FormCardItem>
                )}
              />
              <FormField
                control={form.control}
                name="mode"
                render={({ field }) => (
                  <FormCardItem>
                    <FormLabel>Method</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTriggerFull>
                          <SelectValue />
                        </SelectTriggerFull>
                      </FormControl>
                      <SelectContent>
                        {alertSourceVerifyMode.map((value) => (
                          <SelectItem key={value} value={value}>
                            {modeLabel[value]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>{modeDescription[mode]}</FormDescription>
                    <FormMessage />
                  </FormCardItem>
                )}
              />
              {signs ? (
                <FormField
                  control={form.control}
                  name="header"
                  render={({ field }) => (
                    <FormCardItem>
                      <FormLabel>Header</FormLabel>
                      <FormControl>
                        <InputMono
                          placeholder={
                            mode === "hmac" ? "x-signature" : "x-webhook-secret"
                          }
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormCardItem>
                  )}
                />
              ) : null}
              {mode === "hmac" ? (
                <FormField
                  control={form.control}
                  name="encoding"
                  render={({ field }) => (
                    <FormCardItem>
                      <FormLabel>Encoding</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <FormControl>
                          <SelectTriggerFull>
                            <SelectValue />
                          </SelectTriggerFull>
                        </FormControl>
                        <SelectContent>
                          {alertSourceVerifyEncoding.map((encoding) => (
                            <SelectItem key={encoding} value={encoding}>
                              {encoding}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormDescription>
                        How the signature in the header is written.
                      </FormDescription>
                      <FormMessage />
                    </FormCardItem>
                  )}
                />
              ) : null}
            </FormCardContent>
          ) : null}
          {editable && signs ? <FormCardSeparator /> : null}
          {signs ? (
            <FormCardContent grid="2">
              <FormField
                control={form.control}
                name="ownSecret"
                render={({ field }) => (
                  <FormCardItem>
                    <FormLabel>Use your own secret</FormLabel>
                    <FormControl>
                      <Input
                        type="password"
                        autoComplete="off"
                        placeholder="At least 8 characters"
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      {hasSecret
                        ? "Replaces the current signing secret."
                        : "Leave it empty to have one generated."}
                    </FormDescription>
                    <FormMessage />
                  </FormCardItem>
                )}
              />
            </FormCardContent>
          ) : null}
          <FormCardFooter>
            <Button
              size="sm"
              type="submit"
              disabled={isPending || (!editable && !ownSecret.trim())}
            >
              {isPending ? "Submitting..." : "Submit"}
            </Button>
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
