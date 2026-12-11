"use client";

import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import Link from "next/link";
import { useQueryStates } from "nuqs";
import { useTransition } from "react";
import { toast } from "sonner";

import { WorkspaceSummary } from "@/components/common/workspace-summary";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardTitle,
} from "@/components/content/form/card";
import {
  EmptyStateContainer,
  EmptyStateDescription,
  EmptyStateTitle,
  EmptyStateActions,
} from "@/components/content/layout/empty-state";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { formatDate } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";
import { switchWorkspace } from "@/lib/workspace-cookie";

import { searchParamsParsers } from "./search-params";

export function Client() {
  const trpc = useTRPC();
  const [isPending, startTransition] = useTransition();
  const [{ token }] = useQueryStates(searchParamsParsers);
  const { data: invitation, error } = useQuery({
    ...trpc.invitation.get.queryOptions({ token }),
    retry: false,
  });
  const acceptInvitationMutation = useMutation(
    trpc.invitation.accept.mutationOptions({
      onSuccess: (workspace) => {
        if (!workspace) return;
        switchWorkspace(workspace.slug);
      },
    }),
  );

  // TODO: check if we can have a high level wrapper for isTRPCClientError errors
  if (isTRPCClientError(error)) {
    return (
      <SectionGroup>
        <Section id="invitation">
          <SectionHeader>
            <SectionTitle>Invitation</SectionTitle>
            <SectionDescription>
              This invitation can&apos;t be opened.
            </SectionDescription>
          </SectionHeader>
          <EmptyStateContainer>
            <EmptyStateTitle>Invitation unavailable</EmptyStateTitle>
            <EmptyStateDescription mono>{error.message}</EmptyStateDescription>
            <EmptyStateActions>
              <Button size="sm" variant="outline" asChild>
                <Link href="/overview">Back to overview</Link>
              </Button>
            </EmptyStateActions>
          </EmptyStateContainer>
        </Section>
      </SectionGroup>
    );
  }

  if (!invitation) return null;
  if (invitation.acceptedAt) return null;

  const { workspace } = invitation;

  return (
    <SectionGroup>
      <Section id="invitation">
        <SectionHeader>
          <SectionTitle>Invitation</SectionTitle>
          <SectionDescription>
            Accepting switches you into the workspace. You can switch back
            anytime from the sidebar.
          </SectionDescription>
        </SectionHeader>
        <FormCard id="join-workspace">
          <FormCardHeader>
            <FormCardTitle>Join workspace</FormCardTitle>
            <FormCardDescription>
              You were invited as{" "}
              <Text tone="foreground" font="mono">
                {invitation.role}
              </Text>{" "}
              via{" "}
              <Text tone="foreground" font="mono">
                {invitation.email}
              </Text>
              .
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent>
            <WorkspaceSummary
              slug={workspace.slug}
              name={workspace.name}
              plan={workspace.plan}
            />
          </FormCardContent>
          <FormCardFooter>
            <FormCardFooterInfo>
              Invitation expires {formatDate(invitation.expiresAt)}.
            </FormCardFooterInfo>
            <Button
              size="sm"
              disabled={isPending}
              onClick={() => {
                startTransition(async () => {
                  try {
                    const promise = acceptInvitationMutation.mutateAsync({
                      id: invitation.id,
                    });
                    toast.promise(promise, {
                      loading: "Accepting invitation...",
                      success: "Invitation accepted",
                      error: (error) => {
                        if (isTRPCClientError(error)) {
                          return error.message;
                        }
                        return "Failed to accept invitation";
                      },
                    });
                    await promise;
                  } catch (error) {
                    console.error(error);
                  }
                });
              }}
            >
              {isPending ? "Accepting..." : "Accept Invitation"}
            </Button>
          </FormCardFooter>
        </FormCard>
      </Section>
    </SectionGroup>
  );
}
