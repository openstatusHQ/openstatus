"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { isTRPCClientError } from "@trpc/client";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Link } from "@/components/common/link/link";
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
import { NAV } from "@/config/nav";
import { formatSlaTarget } from "@/data/sla-policies.client";

const NONE = "none";
const schema = z.object({ slaPolicyId: z.string() });
type FormValues = z.infer<typeof schema>;

type Policy = { id: number; name: string; target: number; isDefault: boolean };

/** Attaches one of `policies` (already filtered to the subject's type), or none. */
export function FormSlaPolicyAttach({
  subject,
  policies,
  defaultValue,
  onSubmit,
}: {
  subject: "status page" | "monitor";
  policies: Policy[];
  defaultValue: number | null;
  onSubmit: (slaPolicyId: number | null) => Promise<void>;
}) {
  const [isPending, startTransition] = useTransition();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      slaPolicyId: defaultValue === null ? NONE : String(defaultValue),
    },
  });
  const fallback = policies.find((p) => p.isDefault);

  function submitAction(values: FormValues) {
    if (isPending) return;
    startTransition(async () => {
      try {
        const promise = onSubmit(
          values.slaPolicyId === NONE ? null : Number(values.slaPolicyId),
        );
        toast.promise(promise, {
          loading: "Saving...",
          success: "Saved",
          error: (error) =>
            isTRPCClientError(error) ? error.message : "Failed to save",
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
        <FormCard id="sla-policy">
          <FormCardHeader>
            <FormCardTitle>SLA policy</FormCardTitle>
            <FormCardDescription>
              Judge this {subject}&apos;s monthly availability against a target.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardSeparator />
          <FormCardContent grid="3">
            <FormField
              control={form.control}
              name="slaPolicyId"
              render={({ field }) => (
                <FormCardItem span="sm:2">
                  <FormLabel>Policy</FormLabel>
                  <Select
                    onValueChange={field.onChange}
                    defaultValue={field.value}
                  >
                    <FormControl>
                      <SelectTriggerFull>
                        <SelectValue />
                      </SelectTriggerFull>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value={NONE}>
                        {fallback
                          ? `Workspace default (${fallback.name}, ${formatSlaTarget(fallback.target)})`
                          : "No policy"}
                      </SelectItem>
                      {policies.map((policy) => (
                        <SelectItem key={policy.id} value={String(policy.id)}>
                          {policy.name} ({formatSlaTarget(policy.target)})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Each month in History is marked met or missed against the
                    policy&apos;s target.
                  </FormDescription>
                  <FormMessage />
                </FormCardItem>
              )}
            />
          </FormCardContent>
          <FormCardFooter>
            <FormCardFooterInfo>
              Create and edit policies in{" "}
              <Link href={NAV.slaPolicies.href}>{NAV.slaPolicies.label}</Link>.
            </FormCardFooterInfo>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Submitting..." : "Submit"}
            </Button>
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
