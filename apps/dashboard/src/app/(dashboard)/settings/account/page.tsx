"use client";

import { Grid, GridItem } from "@openstatus/ui/components/custom/grid";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { Input } from "@openstatus/ui/components/ui/input";
import { Label } from "@openstatus/ui/components/ui/label";
import { useMutation, useQuery } from "@tanstack/react-query";
import { signOut } from "next-auth/react";

import { Link } from "@/components/common/link/link";
import { LinkUnderline } from "@/components/common/link/link-underline";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { FormAlertDialog } from "@/components/content/form/alert-dialog";
import {
  FormCardDescription,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardTitle,
  FormCardUpgrade,
} from "@/components/content/form/card";
import {
  FormCard,
  FormCardContent,
  FormCardFooter,
} from "@/components/content/form/card";
import { FormRoot } from "@/components/content/form/layout";
import {
  Section,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { useTRPC } from "@/lib/trpc/client";

export default function Page() {
  const trpc = useTRPC();
  const { data: user } = useQuery(trpc.user.get.queryOptions());
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { data: members } = useQuery(trpc.member.list.queryOptions());

  const deleteAccountMutation = useMutation(
    trpc.user.deleteAccount.mutationOptions(),
  );

  if (!user || !workspace || !members) return null;

  const isOwner = members.find((m) => m.user.id === user.id)?.role === "owner";
  const hasPaidPlan = !!workspace.plan && workspace.plan !== "free";
  const isDeleteDisabled = isOwner && hasPaidPlan;

  return (
    <SectionGroup>
      <Section id="account">
        <SectionHeader>
          <SectionTitle>Account</SectionTitle>
        </SectionHeader>
        <FormCard id="personal-information">
          <FormCardUpgrade />
          <FormCardHeader>
            <FormCardTitle>Personal Information</FormCardTitle>
            <FormCardDescription>
              Manage your personal information.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent>
            <FormRoot layout="grid-3">
              <GridItem span={{ sm: "2" }}>
                <Grid gap="1.5">
                  <Label>Name</Label>
                  <Input defaultValue={user?.name ?? undefined} />
                </Grid>
              </GridItem>
              <GridItem span={{ sm: "2" }}>
                <Grid gap="1.5">
                  <Label>Email</Label>
                  <Input defaultValue={user?.email ?? undefined} />
                </Grid>
              </GridItem>
            </FormRoot>
          </FormCardContent>
          <FormCardFooter align="start">
            <FormCardFooterInfo>
              Please contact us if you want to change your email or name.
            </FormCardFooterInfo>
          </FormCardFooter>
        </FormCard>
        <FormCard id="appearance">
          <FormCardHeader>
            <FormCardTitle>Appearance</FormCardTitle>
            <FormCardDescription>
              Choose your preferred theme.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent last>
            <ThemeToggle />
          </FormCardContent>
        </FormCard>
        <FormCard id="delete-account" variant="destructive">
          <FormCardHeader>
            <FormCardTitle>Delete Account</FormCardTitle>
            <FormCardDescription>
              This will permanently delete your account and remove you from all
              workspaces. This action cannot be undone.
            </FormCardDescription>
          </FormCardHeader>
          {isDeleteDisabled ? (
            <FormCardContent>
              <Text as="p" tone="destructive" size="sm">
                You must cancel your subscription before deleting your account.
                Go to{" "}
                <LinkUnderline href="/settings/billing#usage">
                  Billing
                </LinkUnderline>{" "}
                to manage your subscription.
              </Text>
            </FormCardContent>
          ) : null}
          <FormCardFooter variant="destructive">
            <FormCardFooterInfo>
              Need help? Contact us at{" "}
              <Link href="mailto:ping@openstatus.dev">ping@openstatus.dev</Link>
              .
            </FormCardFooterInfo>
            <FormAlertDialog
              confirmationValue={user.email || user.name || "delete-account"}
              submitAction={async () => {
                await deleteAccountMutation.mutateAsync();
                await signOut({ redirectTo: "/" });
              }}
            >
              <Button
                variant="destructive"
                size="sm"
                disabled={isDeleteDisabled}
              >
                Delete
              </Button>
            </FormAlertDialog>
          </FormCardFooter>
        </FormCard>
      </Section>
    </SectionGroup>
  );
}
