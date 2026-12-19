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
import { Input } from "@openstatus/ui/components/ui/input";
import { isTRPCClientError } from "@trpc/client";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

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
import { FormCardItem, FormRoot } from "@/components/content/form/layout";

const schema = z.object({
  homepageUrl: z.string().optional(),
  contactUrl: z.string().optional(),
});

type FormValues = z.infer<typeof schema>;

export function FormLinks({
  defaultValues,
  onSubmit,
}: {
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const [isPending, startTransition] = useTransition();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? {
      homepageUrl: "",
      contactUrl: "",
    },
  });

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Saving...",
          success: "Saved",
          error: (error) => {
            if (isTRPCClientError(error)) {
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
      <FormRoot layout="none" onSubmit={form.handleSubmit(submitAction)}>
        <FormCard id="links">
          <FormCardHeader>
            <FormCardTitle>Links</FormCardTitle>
            <FormCardDescription>
              Configure the links for the status page.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent grid="3">
            <FormField
              control={form.control}
              name="homepageUrl"
              render={({ field }) => (
                <FormCardItem span="sm:2">
                  <FormLabel>Homepage URL</FormLabel>
                  <FormControl>
                    <Input placeholder="https://acme.com" {...field} />
                  </FormControl>
                  <FormMessage />
                  <FormDescription>
                    What URL should the logo link to? Leave empty to hide.
                  </FormDescription>
                </FormCardItem>
              )}
            />
            <FormField
              control={form.control}
              name="contactUrl"
              render={({ field }) => (
                <FormCardItem span="sm:2">
                  <FormLabel>Contact URL</FormLabel>
                  <FormControl>
                    <Input placeholder="https://acme.com/contact" {...field} />
                  </FormControl>
                  <FormMessage />
                  <FormDescription>
                    Enter the URL for your contact page. Or start with{" "}
                    <InlineCode variant="chip">mailto:</InlineCode> to open the
                    email client. Leave empty to hide.
                  </FormDescription>
                </FormCardItem>
              )}
            />
          </FormCardContent>
          <FormCardFooter>
            <FormCardFooterInfo>
              Learn more about{" "}
              <Link
                href="https://www.openstatus.dev/docs/tutorial/how-to-configure-status-page/#3-links"
                rel="noreferrer"
                target="_blank"
              >
                links
              </Link>
              .
            </FormCardFooterInfo>
            <Button size="sm" type="submit" disabled={isPending}>
              {isPending ? "Submitting..." : "Submit"}
            </Button>
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
