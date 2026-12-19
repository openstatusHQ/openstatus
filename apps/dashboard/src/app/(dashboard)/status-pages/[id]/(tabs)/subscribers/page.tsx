"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Lock, Add, Email, ExternalLink } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import NextLink from "next/link";
import { notFound, useParams } from "next/navigation";
import { useState } from "react";

import { Link } from "@/components/common/link/link";
import {
  BillingOverlay,
  BillingOverlayButton,
  BillingOverlayContainer,
  BillingOverlayDescription,
} from "@/components/content/billing/overlay";
import {
  EmptyStateActions,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import {
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionHeaderRow,
  SectionTitle,
  SectionHeaderActions,
} from "@/components/content/layout/section";
import { Section } from "@/components/content/layout/section";
import { columns } from "@/components/data-table/subscribers/columns";
import { SubscribersDataTableToolbar } from "@/components/data-table/subscribers/data-table-toolbar";
import { UpgradeDialog } from "@/components/dialogs/upgrade";
import { FormSheetSubscriber } from "@/components/forms/subscriber/sheet";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";
import { toComponentOptions } from "@/data/page-components.client";
import { getPageUrl } from "@/data/status-pages.client";
import { useTRPC } from "@/lib/trpc/client";

type Subscriber = RouterOutputs["pageSubscriber"]["list"][number];

const EXAMPLES = [
  {
    id: 1,
    email: "max@openstatus.dev",
    createdAt: new Date(),
    pageId: 1,
    channelType: "email",
    source: "self_signup",
    name: null,
    acceptedAt: new Date(),
    unsubscribedAt: null,
    components: [],
    isEntirePage: true,
    webhookUrl: null,
    channelConfig: null,
  },
  {
    id: 2,
    email: "thibault@openstatus.dev",
    createdAt: new Date(),
    pageId: 1,
    channelType: "email",
    source: "self_signup",
    name: null,
    acceptedAt: new Date(),
    unsubscribedAt: null,
    components: [],
    isEntirePage: true,
    webhookUrl: null,
    channelConfig: null,
  },
] satisfies Subscriber[];

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const pageId = Number(id);
  if (!Number.isInteger(pageId) || pageId <= 0) notFound();
  const [openDialog, setOpenDialog] = useState(false);
  const [openAdd, setOpenAdd] = useState(false);
  const trpc = useTRPC();
  const { data: page } = useQuery(trpc.page.get.queryOptions({ id: pageId }));
  const { data: subscribers, refetch } = useQuery(
    trpc.pageSubscriber.list.queryOptions({ pageId }),
  );
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { data: components } = useQuery(
    trpc.pageComponent.list.queryOptions({ pageId }),
  );

  const createAction = useMutation(
    trpc.pageSubscriber.createSubscription.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );

  if (!workspace) return null;

  const isLimited = workspace.limits["status-subscribers"] === false;
  const items = toComponentOptions(
    components ?? [],
    page?.pageComponentGroups ?? [],
  );

  return (
    <SectionGroup>
      <Section id="subscribers">
        <SectionHeaderRow>
          <SectionHeader>
            <SectionTitle>{page?.title}</SectionTitle>
            <SectionDescription>List of all subscribers.</SectionDescription>
          </SectionHeader>
          <SectionHeaderActions>
            {isLimited ? (
              <Button
                data-track="paywall_viewed"
                data-limit="status-subscribers"
                variant="outline"
                size="sm"
                onClick={() => setOpenDialog(true)}
              >
                <Lock /> Add subscriber
              </Button>
            ) : (
              <FormSheetSubscriber
                open={openAdd}
                onOpenChange={setOpenAdd}
                items={items}
                onSubmit={async (values) => {
                  if (values.channelType === "email") {
                    await createAction.mutateAsync({
                      pageId,
                      channelType: "email",
                      email: values.email,
                      name: values.name || null,
                      componentIds: values.componentIds,
                    });
                  } else {
                    await createAction.mutateAsync({
                      pageId,
                      channelType: "webhook",
                      webhookUrl: values.webhookUrl,
                      name: values.name || null,
                      headers: values.headers,
                      componentIds: values.componentIds,
                    });
                  }
                }}
              >
                {/* while the list is empty its empty state carries the action */}
                {subscribers?.length !== 0 ? (
                  <Button variant="outline" size="sm">
                    <Add /> Add subscriber
                  </Button>
                ) : null}
              </FormSheetSubscriber>
            )}
          </SectionHeaderActions>
        </SectionHeaderRow>
      </Section>
      <Section id="subscribers-table">
        {isLimited ? (
          <BillingOverlayContainer>
            <DataTable
              paginationComponent={DataTablePaginationSimple}
              columns={columns}
              toolbarComponent={SubscribersDataTableToolbar}
              data={[...EXAMPLES, ...EXAMPLES, ...EXAMPLES]}
            />
            <BillingOverlay>
              <BillingOverlayButton
                data-track="paywall_viewed"
                data-limit="status-subscribers"
                onClick={() => setOpenDialog(true)}
              >
                <Lock />
                Upgrade
              </BillingOverlayButton>
              <BillingOverlayDescription>
                Keep your users in the loop with status page updates.{" "}
                <Link
                  href="https://www.openstatus.dev/docs/reference/subscriber/"
                  rel="noreferrer"
                  target="_blank"
                >
                  Learn more
                </Link>
                .
              </BillingOverlayDescription>
            </BillingOverlay>
            <UpgradeDialog
              open={openDialog}
              onOpenChange={setOpenDialog}
              limit="status-subscribers"
            />
          </BillingOverlayContainer>
        ) : subscribers ? (
          <DataTable
            columns={columns}
            data={subscribers}
            toolbarComponent={SubscribersDataTableToolbar}
            paginationComponent={DataTablePaginationSimple}
            emptyState={
              <DataTableEmpty>
                <EmptyStateMedia>
                  <Email />
                </EmptyStateMedia>
                <EmptyStateTitle>No subscribers yet</EmptyStateTitle>
                <EmptyStateDescription>
                  Visitors subscribe from the public page and get an email on
                  every update. You can also add people by hand.
                </EmptyStateDescription>
                <EmptyStateActions>
                  <Button size="sm" onClick={() => setOpenAdd(true)}>
                    Add subscriber
                  </Button>
                  {page ? (
                    <Button size="sm" variant="outline" asChild>
                      <NextLink
                        href={getPageUrl(page)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <ExternalLink />
                        Open public page
                      </NextLink>
                    </Button>
                  ) : null}
                </EmptyStateActions>
              </DataTableEmpty>
            }
          />
        ) : null}
      </Section>
    </SectionGroup>
  );
}
