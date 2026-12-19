"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Lock } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { Input } from "@openstatus/ui/components/ui/input";
import {
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@openstatus/ui/components/ui/tabs";
import { Tabs } from "@openstatus/ui/components/ui/tabs";
import { isTRPCClientError } from "@trpc/client";
import NextLink from "next/link";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Link } from "@/components/common/link/link";
import {
  FormCardContent,
  FormCardDescription,
  FormCardHeader,
  FormCardSeparator,
  FormCardTitle,
  FormCardUpgrade,
} from "@/components/content/form/card";
import { FormCard } from "@/components/content/form/card";
import {
  FormCardFooter,
  FormCardFooterInfo,
} from "@/components/content/form/card";
import { FormCardItem, FormRoot } from "@/components/content/form/layout";
import { DataTable as InvitationsDataTable } from "@/components/data-table/settings/invitations/data-table";
import { DataTable as MembersDataTable } from "@/components/data-table/settings/members/data-table";

const schema = z.object({
  email: z.email(),
  role: z.enum(["member"]),
});

type FormValues = z.infer<typeof schema>;

export function FormMembers({
  locked,
  onCreate,
}: {
  locked?: boolean;
  onCreate: (values: FormValues) => Promise<void>;
}) {
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: "",
      role: "member",
    },
  });
  const [isPending, startTransition] = useTransition();

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onCreate(values);
        toast.promise(promise, {
          loading: "Saving...",
          success: () => "Saved",
          error: (error) =>
            isTRPCClientError(error) ? error.message : "Failed to save",
        });
        await promise;
        form.reset();
      } catch (error) {
        console.error(error);
      }
    });
  }

  return (
    <Form {...form}>
      <FormRoot layout="none" onSubmit={form.handleSubmit(submitAction)}>
        <FormCard id="team-members">
          {locked ? <FormCardUpgrade /> : null}
          <FormCardHeader>
            <FormCardTitle>Team</FormCardTitle>
            <FormCardDescription>Manage your team members.</FormCardDescription>
          </FormCardHeader>
          <FormCardContent>
            <Tabs defaultValue="members">
              <TabsList>
                <TabsTrigger value="members">Members</TabsTrigger>
                <TabsTrigger value="pending">Pending</TabsTrigger>
              </TabsList>
              <TabsContent value="members">
                <MembersDataTable />
              </TabsContent>
              <TabsContent value="pending">
                <InvitationsDataTable />
              </TabsContent>
            </Tabs>
          </FormCardContent>
          <FormCardSeparator />
          <FormCardContent grid="3">
            <FormField
              control={form.control}
              disabled={locked}
              name="email"
              render={({ field }) => (
                <FormCardItem span="sm:2">
                  <FormLabel>Add member</FormLabel>
                  <FormControl>
                    <Input
                      type="email"
                      placeholder="Email"
                      disabled={locked}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                  <FormCardDescription>
                    Send an invitation to join the team.
                  </FormCardDescription>
                </FormCardItem>
              )}
            />
          </FormCardContent>
          <FormCardFooter>
            {locked ? (
              <>
                <FormCardFooterInfo>
                  This feature is available on the{" "}
                  <Link
                    href="https://www.openstatus.dev/changelog/team-invites"
                    rel="noreferrer"
                    target="_blank"
                  >
                    Starter plan
                  </Link>
                  .
                </FormCardFooterInfo>
                <Button
                  data-track="paywall_viewed"
                  data-limit="members"
                  type="button"
                  size="sm"
                  asChild
                >
                  <NextLink href="/settings/billing?highlight=members#plans">
                    <Lock />
                    Upgrade
                  </NextLink>
                </Button>
              </>
            ) : (
              <Button type="submit" size="sm" disabled={isPending}>
                {isPending ? "Submitting..." : "Submit"}
              </Button>
            )}
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
