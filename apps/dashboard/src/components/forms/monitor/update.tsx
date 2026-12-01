"use client";

import { deserialize } from "@openstatus/assertions";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";

import { FormCardGroup } from "@/components/content/form/card";
import { FormSlaPolicyAttach } from "@/components/forms/sla-policy/form-attach";
import { useTRPC } from "@/lib/trpc/client";

import { FormDangerZone } from "./form-danger-zone";
import {
  FOLLOW_REDIRECTS_DEFAULT,
  FormFollowRedirect,
} from "./form-follow-redirect";
import { FormGeneral } from "./form-general";
import { FormHeartbeat } from "./form-heartbeat";
import { FormNotifiers } from "./form-notifiers";
import { FormOtel } from "./form-otel";
import { FormResponseTime } from "./form-response-time";
import { FormRetry, RETRY_DEFAULT } from "./form-retry";
import { FormSchedulingRegions } from "./form-scheduling-regions";
import { FormTags } from "./form-tags";
import { FormVisibility } from "./form-visibility";

export function FormMonitorUpdate() {
  const { id } = useParams<{ id: string }>();
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: monitor, refetch } = useQuery(
    trpc.monitor.get.queryOptions({ id: Number.parseInt(id) }),
  );
  const { data: statusPages } = useQuery(trpc.page.list.queryOptions());
  const { data: privateLocations } = useQuery(
    trpc.privateLocation.list.queryOptions(),
  );
  const { data: notifications } = useQuery(
    trpc.notification.list.queryOptions(),
  );
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const updateRetryMutation = useMutation(
    trpc.monitor.updateRetry.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );
  const updateOtelMutation = useMutation(
    trpc.monitor.updateOtel.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );
  const updateSchedulingRegionsMutation = useMutation(
    trpc.monitor.updateSchedulingRegions.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );
  const updateResponseTimeMutation = useMutation(
    trpc.monitor.updateResponseTime.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );
  const updateTagsMutation = useMutation(
    trpc.monitor.updateTags.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );
  const isHeartbeat = monitor?.jobType === "heartbeat";
  const { data: heartbeat, refetch: refetchHeartbeat } = useQuery({
    ...trpc.monitor.heartbeat.queryOptions({ id: Number.parseInt(id) }),
    enabled: isHeartbeat,
  });
  const regenerateHeartbeatTokenMutation = useMutation(
    trpc.monitor.regenerateHeartbeatToken.mutationOptions({
      onSuccess: () => refetchHeartbeat(),
    }),
  );
  const slaEnabled = workspace?.features.includes("sla-policy") ?? false;
  const { data: slaPolicies } = useQuery({
    ...trpc.slaPolicy.list.queryOptions(),
    enabled: slaEnabled,
  });
  const updateSlaPolicyMutation = useMutation(
    trpc.monitor.updateSlaPolicy.mutationOptions({
      onSuccess: async () => {
        await refetch();
        await queryClient.invalidateQueries({
          queryKey: trpc.monitorIncident.report.pathKey(),
        });
      },
    }),
  );
  const updateFollowRedirectsMutation = useMutation(
    trpc.monitor.updateFollowRedirects.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );

  const updateGeneralMutation = useMutation(
    trpc.monitor.updateGeneral.mutationOptions({
      onSuccess: () => {
        // NOTE: invalidate the list query to update the monitor in the list (especially the name)
        queryClient.invalidateQueries({
          queryKey: trpc.monitor.list.queryKey(),
        });
        refetch();
        if (isHeartbeat) refetchHeartbeat();
      },
      onError: (err) => {
        // TODO: open dialog
        console.error(err);
      },
    }),
  );

  const updateNotifiersMutation = useMutation(
    trpc.monitor.updateNotifiers.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );

  const deleteMonitorMutation = useMutation(
    trpc.monitor.delete.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: trpc.monitor.list.queryKey(),
        });
        router.push("/monitors");
      },
    }),
  );

  if (
    !monitor ||
    !statusPages ||
    !notifications ||
    !workspace ||
    !privateLocations
  )
    return null;

  return (
    <FormCardGroup>
      <FormGeneral
        defaultValues={{
          type: monitor.jobType as
            | "http"
            | "tcp"
            | "dns"
            | "icmp"
            | "grpc"
            | "heartbeat",
          url: monitor.url,
          name: monitor.name,
          method: monitor.method as "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
          headers: monitor.headers ?? [],
          body: monitor.body,
          active: monitor.active ?? true,
          // TODO: move to server after migration
          assertions: monitor?.assertions
            ? deserialize(monitor?.assertions).map((a) => a.schema)
            : [],
          grpcService: monitor.grpcService ?? "",
          grpcTls: monitor.grpcTls ?? "tls",
          skipCheck: false,
          saveCheck: false,
          heartbeatPeriod: monitor.heartbeatPeriod ?? undefined,
          heartbeatGrace: monitor.heartbeatGrace ?? undefined,
        }}
        onSubmit={async (values) => {
          await updateGeneralMutation.mutateAsync({
            id: Number.parseInt(id),
            name: values.name,
            jobType: values.type,
            url: values.url,
            method: values.method,
            headers: values.headers,
            body: values.body,
            assertions: values.assertions,
            grpcService: values.grpcService,
            grpcTls: values.grpcTls,
            skipCheck: values.skipCheck,
            saveCheck: values.saveCheck,
            active: values.active,
            heartbeatPeriod: values.heartbeatPeriod,
            heartbeatGrace: values.heartbeatGrace,
          });
        }}
      />
      {isHeartbeat && heartbeat ? (
        <FormHeartbeat
          pingUrl={heartbeat.pingUrl}
          onRegenerateToken={async () => {
            await regenerateHeartbeatTokenMutation.mutateAsync({
              id: Number.parseInt(id),
            });
          }}
        />
      ) : null}
      {isHeartbeat ? null : (
        <FormResponseTime
          defaultValues={{
            timeout: monitor.timeout,
            degradedAfter: monitor.degradedAfter ?? undefined,
          }}
          onSubmit={async (values) => {
            await updateResponseTimeMutation.mutateAsync({
              id: Number.parseInt(id),
              timeout: values.timeout,
              degradedAfter: values.degradedAfter ?? undefined,
            });
          }}
        />
      )}
      <FormTags
        defaultValues={{
          tags: monitor.tags,
        }}
        onSubmit={async (values) => {
          await updateTagsMutation.mutateAsync({
            id: Number.parseInt(id),
            tags: values.tags.map((tag) => tag.id),
          });
        }}
      />
      {isHeartbeat ? null : (
        <FormSchedulingRegions
          privateLocations={privateLocations}
          defaultValues={{
            regions: monitor.regions,
            periodicity: monitor.periodicity,
            privateLocations: monitor.privateLocations.map(({ id }) => id),
          }}
          onSubmit={async (values) => {
            await updateSchedulingRegionsMutation.mutateAsync({
              id: Number.parseInt(id),
              regions: values.regions,
              periodicity: values.periodicity,
              privateLocations: values.privateLocations,
            });
          }}
        />
      )}
      <FormNotifiers
        notifiers={notifications}
        defaultValues={{
          notifiers: monitor.notifications.map(({ id }) => id),
        }}
        onSubmit={async (values) => {
          await updateNotifiersMutation.mutateAsync({
            id: Number.parseInt(id),
            notifiers: values.notifiers,
          });
        }}
      />
      {isHeartbeat ? null : (
        <>
          <FormRetry
            defaultValues={{
              retry: monitor.retry ?? RETRY_DEFAULT,
            }}
            onSubmit={async (values) =>
              await updateRetryMutation.mutateAsync({
                id: Number.parseInt(id),
                retry: values.retry ?? RETRY_DEFAULT,
              })
            }
          />
          <FormFollowRedirect
            defaultValues={{
              followRedirects:
                monitor.followRedirects ?? FOLLOW_REDIRECTS_DEFAULT,
            }}
            onSubmit={async (values) =>
              await updateFollowRedirectsMutation.mutateAsync({
                id: Number.parseInt(id),
                followRedirects:
                  values.followRedirects ?? FOLLOW_REDIRECTS_DEFAULT,
              })
            }
          />
          <FormOtel
            locked={workspace.limits.otel === false}
            defaultValues={{
              endpoint: monitor.otelEndpoint ?? "",
              headers: monitor.otelHeaders ?? [],
            }}
            onSubmit={async (values) => {
              await updateOtelMutation.mutateAsync({
                id: Number.parseInt(id),
                otelEndpoint: values.endpoint,
                otelHeaders: values.headers,
              });
            }}
          />
          <FormVisibility monitorId={monitor.id} />
        </>
      )}
      {slaEnabled && slaPolicies ? (
        <FormSlaPolicyAttach
          subject="monitor"
          policies={slaPolicies.filter((policy) => policy.type === "monitor")}
          defaultValue={monitor.slaPolicyId}
          onSubmit={async (slaPolicyId) => {
            await updateSlaPolicyMutation.mutateAsync({
              id: Number.parseInt(id),
              slaPolicyId,
            });
          }}
        />
      ) : null}
      <FormDangerZone
        title={monitor.name}
        onSubmit={async () => {
          await deleteMonitorMutation.mutateAsync({ id: Number.parseInt(id) });
        }}
      />
    </FormCardGroup>
  );
}
