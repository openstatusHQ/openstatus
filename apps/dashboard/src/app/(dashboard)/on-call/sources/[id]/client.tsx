"use client";

import type { AlertSourceVerify } from "@openstatus/db/src/schema/alerts/native";
import { Inbox } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { useQuery } from "@tanstack/react-query";
import type { Row } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { StatusDot } from "@/components/common/status/dot";
import {
  DetailActions,
  DetailHeader,
  DetailInput,
  DetailMain,
  DetailMetaTime,
  DetailSection,
  DetailSectionCount,
  DetailSectionHeader,
  DetailSectionTitle,
  DetailTitle,
  DetailTitleRow,
} from "@/components/content/detail/detail";
import {
  PropertiesInline,
  PropertiesPanel,
  PropertyItem,
  PropertySection,
} from "@/components/content/detail/properties";
import { FormCardGroup } from "@/components/content/form/card";
import { AppPanel } from "@/components/content/layout/app-panel";
import {
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import { SectionGroup } from "@/components/content/layout/section";
import {
  type AlertEventRow,
  columns,
} from "@/components/data-table/alert-events/columns";
import { DataTableRowDetails } from "@/components/data-table/alert-events/data-table-row-details";
import {
  AlertSourceActions,
  useDeleteAlertSource,
  useUpdateAlertSource,
} from "@/components/dropdowns/alert-source-actions";
import { FormDangerZone } from "@/components/forms/alert-source/form-danger-zone";
import { FormEndpoint } from "@/components/forms/alert-source/form-endpoint";
import { FormMapping } from "@/components/forms/alert-source/form-mapping";
import { FormVerification } from "@/components/forms/alert-source/form-verification";
import {
  AlertSourceSigningSecret,
  useAlertSourceSigningSecret,
} from "@/components/forms/alert-source/signing-secret";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

const ACCEPTED_POLL_MS = 5_000;

function verificationNote(verify: AlertSourceVerify, label: string): string {
  if (verify.mode === "header") {
    return `${label} sends the signing secret in the ${verify.header} header${verify.prefix ? ` after "${verify.prefix}"` : ""}.`;
  }
  return `${label} signs the raw body with the signing secret; the signature goes in the ${verify.header} header.`;
}

function EventDetails({ row }: { row: Row<AlertEventRow> }) {
  return <DataTableRowDetails row={row.original} />;
}

export function Client({ id }: { id: number }) {
  const trpc = useTRPC();
  const router = useRouter();
  const { data: source } = useQuery(trpc.alertSource.get.queryOptions({ id }));
  const { data: secret } = useQuery(
    trpc.alertSource.getSecret.queryOptions({ id }),
  );
  const { data: presets } = useQuery(
    trpc.alertSource.listPresets.queryOptions(),
  );
  const { data: events = [], isError: eventsError } = useQuery({
    ...trpc.alertSource.listEvents.queryOptions({ sourceId: id }),
    // the ingest worker settles accepted events while the page is open
    refetchInterval: (query) =>
      query.state.data?.some((event) => event.status === "accepted")
        ? ACCEPTED_POLL_MS
        : false,
  });
  const updateStatus = useUpdateAlertSource(id);
  const rename = useUpdateAlertSource(id);
  const updateVerification = useUpdateAlertSource(id);
  const updateMapping = useUpdateAlertSource(id);
  const signingSecret = useAlertSourceSigningSecret(id);
  const onDeleted = () => router.push("/on-call/sources");
  const remove = useDeleteAlertSource(id, onDeleted);

  if (!source) return null;

  const preset = presets?.find((p) => p.kind === source.kind);
  const editable = source.kind === "webhook";
  const signs = source.verify.mode !== "token";

  const properties = (
    <>
      <PropertySection label="Properties">
        <PropertyItem
          label="Status"
          saving={updateStatus.isPending}
          options={[
            { value: "active", label: "Active" },
            { value: "disabled", label: "Disabled" },
          ]}
          value={source.status}
          onValueChange={(value) => {
            if (value === source.status) return;
            if (value !== "active" && value !== "disabled") return;
            const promise = updateStatus.mutateAsync({ id, status: value });
            toast.promise(promise, {
              loading: value === "active" ? "Enabling..." : "Disabling...",
              success: value === "active" ? "Enabled" : "Disabled",
              error: (error) => errorMessage(error),
            });
          }}
          renderOption={(option) => (
            <>
              <StatusDot
                variant={option.value === "active" ? "success" : "default"}
              />
              {option.label}
            </>
          )}
        />
        <PropertyItem label="Kind">{preset?.label ?? source.kind}</PropertyItem>
        <PropertyItem label="Last received" muted={!source.lastReceivedAt}>
          {source.lastReceivedAt ? (
            <DetailMetaTime date={source.lastReceivedAt} side="left" />
          ) : (
            "Never"
          )}
        </PropertyItem>
      </PropertySection>
      {signs ? <AlertSourceSigningSecret state={signingSecret} /> : null}
    </>
  );

  return (
    <>
      <SectionGroup>
        <DetailHeader>
          <DetailTitleRow>
            <DetailTitle>
              <DetailInput
                aria-label="Name"
                required
                maxLength={256}
                disabled={rename.isPending}
                value={source.name}
                onCommit={(name) => {
                  const promise = rename.mutateAsync({ id, name });
                  toast.promise(promise, {
                    loading: "Saving...",
                    success: "Saved",
                    error: (error) => errorMessage(error),
                  });
                }}
              />
            </DetailTitle>
            <DetailActions>
              <AlertSourceActions source={source} onDeleted={onDeleted} />
            </DetailActions>
          </DetailTitleRow>
          <PropertiesInline>{properties}</PropertiesInline>
        </DetailHeader>
        <DetailMain>
          <FormCardGroup>
            {secret ? (
              <FormEndpoint source={source} secret={secret} preset={preset} />
            ) : null}
            {editable || signs ? (
              <FormVerification
                editable={editable}
                description={
                  editable
                    ? "To sign requests, send a static header or an HMAC-SHA256 of the raw body, on top of the token in the URL."
                    : verificationNote(
                        source.verify,
                        preset?.label ?? source.kind,
                      )
                }
                hasSecret={signs}
                defaultValues={{
                  decode: source.decode,
                  mode: source.verify.mode,
                  header: source.verify.header ?? "",
                  encoding: source.verify.encoding ?? "hex",
                  ownSecret: "",
                }}
                onSubmit={async (values) => {
                  const signingSecret =
                    values.mode !== "token" && values.ownSecret
                      ? values.ownSecret
                      : undefined;
                  await updateVerification.mutateAsync(
                    editable
                      ? {
                          id,
                          decode: values.decode,
                          signingSecret,
                          verify:
                            values.mode === "token"
                              ? { mode: values.mode }
                              : values.mode === "header"
                                ? { mode: values.mode, header: values.header }
                                : {
                                    mode: values.mode,
                                    header: values.header,
                                    encoding: values.encoding,
                                  },
                        }
                      : { id, signingSecret },
                  );
                }}
              />
            ) : null}
            {preset ? (
              <FormMapping
                defaultValues={{
                  mapping: source.mapping ?? preset.mapping,
                }}
                preset={preset}
                decode={source.decode}
                onSubmit={async (mapping) => {
                  await updateMapping.mutateAsync({ id, mapping });
                }}
                onReset={
                  preset.mapping && source.mapping
                    ? async () => {
                        await updateMapping.mutateAsync({ id, mapping: null });
                      }
                    : undefined
                }
              />
            ) : null}
          </FormCardGroup>
          <DetailSection id="requests">
            <DetailSectionHeader>
              <DetailSectionTitle variant="heading">
                Recent requests
                <DetailSectionCount>{events.length}</DetailSectionCount>
              </DetailSectionTitle>
              <Text tone="muted" size="xs">
                The latest 50
              </Text>
            </DetailSectionHeader>
            <DataTable
              columns={columns}
              data={events}
              pagination={{
                pageIndex: 0,
                pageSize: Math.max(events.length, 1),
              }}
              onRowClick={(row) =>
                row.getCanExpand() ? row.toggleExpanded() : undefined
              }
              rowComponent={EventDetails}
              emptyState={
                <DataTableEmpty>
                  <EmptyStateMedia>
                    <Inbox />
                  </EmptyStateMedia>
                  {eventsError ? (
                    <>
                      <EmptyStateTitle>
                        Requests could not be loaded
                      </EmptyStateTitle>
                      <EmptyStateDescription>
                        Try again in a moment.
                      </EmptyStateDescription>
                    </>
                  ) : (
                    <>
                      <EmptyStateTitle>No requests yet</EmptyStateTitle>
                      <EmptyStateDescription>
                        Every request sent to this source&apos;s URL shows up
                        here, rejected ones included. Run the cURL command above
                        to try it.
                      </EmptyStateDescription>
                    </>
                  )}
                </DataTableEmpty>
              }
            />
          </DetailSection>
          <FormDangerZone title={source.name} onSubmit={remove} />
        </DetailMain>
      </SectionGroup>
      <AppPanel view="alert-source" title="Properties">
        <PropertiesPanel>{properties}</PropertiesPanel>
      </AppPanel>
    </>
  );
}
