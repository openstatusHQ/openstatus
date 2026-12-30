import { Events } from "@openstatus/analytics";
import {
  headerAssertion,
  jsonBodyAssertion,
  recordAssertion,
  statusAssertion,
  textBodyAssertion,
} from "@openstatus/assertions";
import { NotFoundError } from "@openstatus/services";
import { getMonitorUptimeHistory } from "@openstatus/services/frozen-uptime";
import {
  type CreateMonitorInput,
  type UpdateMonitorGeneralInput,
  bulkUpdateMonitors,
  cloneMonitor,
  createMonitor,
  deleteMonitor,
  deleteMonitors,
  getHeartbeatState,
  getMonitor,
  grpcTlsModes,
  listHeartbeatPings,
  listMonitors,
  monitorJobTypes,
  monitorMethods,
  monitorPeriodicity,
  regenerateHeartbeatToken,
  UpdateMonitorConfigInput,
  updateMonitorConfig,
  updateMonitorFollowRedirects,
  updateMonitorGeneral,
  updateMonitorNotifiers,
  updateMonitorOtel,
  updateMonitorResponseTime,
  updateMonitorRetry,
  updateMonitorSchedulingRegions,
  updateMonitorTags,
} from "@openstatus/services/monitor";
import { headerPairSchema } from "@openstatus/utils";
import { z } from "zod";

import { env } from "../env";
import { heartbeatPingUrl } from "../lib/public-url";
import { toServiceCtx, toTRPCError } from "../service-adapter";
import { tb } from "../tb";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import {
  loadTestVariables,
  missingTestVariables,
  testDns,
  testGrpc,
  testHttp,
  testIcmp,
  testTcp,
} from "./checker";

// self-host has no access to the openstatus checker fleet, so the pre-save
// endpoint test can never succeed — skip it entirely.
const isSelfHost = env.SELF_HOST;

// tRPC-side input schemas. These preserve the existing wire contract exactly.

const headerPair = headerPairSchema;
const assertionUnion = z.discriminatedUnion("type", [
  statusAssertion,
  headerAssertion,
  textBodyAssertion,
  jsonBodyAssertion,
  recordAssertion,
]);

const newMonitorTRPCInput = z.object({
  name: z.string(),
  jobType: z.enum(monitorJobTypes),
  url: z.string(),
  method: z.enum(monitorMethods),
  headers: z.array(headerPair),
  body: z.string().optional(),
  assertions: z.array(assertionUnion),
  active: z.boolean().prefault(false),
  saveCheck: z.boolean().prefault(false),
  skipCheck: z.boolean().prefault(false),
  grpcService: z.string().optional(),
  grpcTls: z.enum(grpcTlsModes).optional(),
  heartbeatPeriod: z.number().int().optional(),
  heartbeatGrace: z.number().int().optional(),
});

const updateGeneralTRPCInput = z.object({
  id: z.number(),
  jobType: z.enum(monitorJobTypes),
  url: z.string(),
  method: z.enum(monitorMethods),
  headers: z.array(headerPair),
  body: z.string().optional(),
  name: z.string(),
  assertions: z.array(assertionUnion),
  active: z.boolean().prefault(true),
  skipCheck: z.boolean().prefault(true),
  saveCheck: z.boolean().prefault(false),
  grpcService: z.string().optional(),
  grpcTls: z.enum(grpcTlsModes).optional(),
  heartbeatPeriod: z.number().int().optional(),
  heartbeatGrace: z.number().int().optional(),
});

export const monitorRouter = createTRPCRouter({
  delete: protectedProcedure
    .meta({ track: Events.DeleteMonitor })
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      try {
        await deleteMonitor({
          ctx: toServiceCtx(ctx),
          input: { id: input.id },
        });
      } catch (err) {
        // Preserve the pre-migration idempotent behaviour — old code
        // silently returned when the row was already gone.
        if (err instanceof NotFoundError) return;
        toTRPCError(err);
      }
    }),

  deleteMonitors: protectedProcedure
    .input(z.object({ ids: z.number().array() }))
    .mutation(async ({ ctx, input }) => {
      try {
        await deleteMonitors({
          ctx: toServiceCtx(ctx),
          input: { ids: input.ids },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  updateMonitors: protectedProcedure
    .input(
      z.object({
        ids: z.number().array(),
        public: z.boolean().optional(),
        active: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        await bulkUpdateMonitors({
          ctx: toServiceCtx(ctx),
          input: {
            ids: input.ids,
            public: input.public,
            active: input.active,
          },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  list: protectedProcedure
    .input(z.object({ order: z.enum(["asc", "desc"]).optional() }).optional())
    .query(async ({ ctx, input }) => {
      try {
        const { items } = await listMonitors({
          ctx: toServiceCtx(ctx),
          input: {
            // tRPC consumers (dashboard) want the full set; no paging UI.
            limit: 10_000,
            offset: 0,
            order: input?.order ?? "desc",
          },
        });
        return items;
      } catch (err) {
        toTRPCError(err);
      }
    }),

  get: protectedProcedure
    .input(z.object({ id: z.coerce.number() }))
    .query(async ({ ctx, input }) => {
      try {
        return await getMonitor({
          ctx: toServiceCtx(ctx),
          input: { id: input.id },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  getUptimeHistory: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ ctx, input }) => {
      try {
        return await getMonitorUptimeHistory({
          ctx: toServiceCtx(ctx),
          input: { monitorId: input.id },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  clone: protectedProcedure
    .meta({ track: Events.CloneMonitor })
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      try {
        return await cloneMonitor({
          ctx: toServiceCtx(ctx),
          input: { id: input.id },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  updateRetry: protectedProcedure
    .meta({ track: Events.UpdateMonitor })
    .input(z.object({ id: z.number(), retry: z.number() }))
    .mutation(async ({ ctx, input }) => {
      try {
        await updateMonitorRetry({
          ctx: toServiceCtx(ctx),
          input: { id: input.id, retry: input.retry },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  // Only the fields passed change.
  updateConfig: protectedProcedure
    .meta({ track: Events.UpdateMonitor })
    .input(
      UpdateMonitorConfigInput.pick({
        id: true,
        active: true,
        periodicity: true,
        followRedirects: true,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        await updateMonitorConfig({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  updateFollowRedirects: protectedProcedure
    .meta({ track: Events.UpdateMonitor })
    .input(z.object({ id: z.number(), followRedirects: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      try {
        await updateMonitorFollowRedirects({
          ctx: toServiceCtx(ctx),
          input: {
            id: input.id,
            followRedirects: input.followRedirects,
          },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  updateOtel: protectedProcedure
    .meta({
      track: Events.ConfigureOtel,
      // An empty endpoint switches the export off.
      trackResult: ({ input }) => ({
        enabled: Boolean(
          (input as { otelEndpoint?: string } | undefined)?.otelEndpoint,
        ),
      }),
    })
    .input(
      z.object({
        id: z.number(),
        otelEndpoint: z.string(),
        otelHeaders: z.array(headerPair).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        await updateMonitorOtel({
          ctx: toServiceCtx(ctx),
          input: {
            id: input.id,
            otelEndpoint: input.otelEndpoint,
            otelHeaders: input.otelHeaders,
          },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  updateSchedulingRegions: protectedProcedure
    .meta({
      track: Events.UpdateMonitor,
      // More than zero is a monitor running on a private location.
      trackResult: ({ input }) => {
        const locations = (input as { privateLocations?: unknown } | undefined)
          ?.privateLocations;
        return {
          privateLocations: Array.isArray(locations) ? locations.length : 0,
        };
      },
    })
    .input(
      z.object({
        id: z.number(),
        regions: z.array(z.string()),
        periodicity: z.enum(monitorPeriodicity),
        privateLocations: z.array(z.number()),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        await updateMonitorSchedulingRegions({
          ctx: toServiceCtx(ctx),
          input: {
            id: input.id,
            regions: input.regions,
            periodicity: input.periodicity,
            privateLocations: input.privateLocations,
          },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  updateResponseTime: protectedProcedure
    .meta({ track: Events.UpdateMonitor })
    .input(
      z.object({
        id: z.number(),
        timeout: z.number(),
        degradedAfter: z.number().nullish(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        await updateMonitorResponseTime({
          ctx: toServiceCtx(ctx),
          input: {
            id: input.id,
            timeout: input.timeout,
            degradedAfter: input.degradedAfter,
          },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  updateTags: protectedProcedure
    .meta({ track: Events.UpdateMonitor })
    .input(z.object({ id: z.number(), tags: z.array(z.number()) }))
    .mutation(async ({ ctx, input }) => {
      try {
        await updateMonitorTags({
          ctx: toServiceCtx(ctx),
          input: { id: input.id, tags: input.tags },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  updateGeneral: protectedProcedure
    .meta({ track: Events.UpdateMonitor })
    .input(updateGeneralTRPCInput)
    .mutation(async ({ ctx, input }) => {
      try {
        // Pre-save endpoint check — kept at the tRPC layer because the
        // `testHttp` / `testTcp` / `testDns` helpers hit external URLs and
        // are tRPC-specific UX; services unconditionally save.
        if (!isSelfHost && !input.skipCheck && input.active) {
          const variables = await loadTestVariables(ctx.workspace.id, [
            input.url,
            input.body,
            ...input.headers.map((header) => header.value),
          ]);
          // a target with an unknown key cannot be probed, and saving must not need the key
          const jobType =
            missingTestVariables(input.url, variables).length === 0
              ? input.jobType
              : null;
          if (jobType === "http") {
            await testHttp(
              {
                url: input.url,
                method: input.method,
                headers: input.headers,
                body: input.body,
                assertions: input.assertions.filter(
                  (a) => a.type !== "dnsRecord",
                ),
                region: "ams",
              },
              variables,
            );
          } else if (jobType === "tcp") {
            await testTcp({ url: input.url, region: "ams" }, variables);
          } else if (jobType === "dns") {
            await testDns(
              {
                url: input.url,
                region: "ams",
                assertions: input.assertions.filter(
                  (a) => a.type === "dnsRecord",
                ),
              },
              variables,
            );
          } else if (jobType === "icmp") {
            await testIcmp({ url: input.url, region: "ams" }, variables);
          } else if (jobType === "grpc") {
            await testGrpc(
              {
                url: input.url,
                service: input.grpcService,
                tls: input.grpcTls ?? "tls",
                headers: input.headers,
                region: "ams",
              },
              variables,
            );
          }
        }

        const serviceInput: UpdateMonitorGeneralInput = {
          id: input.id,
          name: input.name,
          jobType: input.jobType,
          url: input.url,
          method: input.method,
          headers: input.headers,
          body: input.body,
          assertions: input.assertions,
          active: input.active,
          grpcService: input.grpcService,
          grpcTls: input.grpcTls,
          heartbeatPeriod: input.heartbeatPeriod,
          heartbeatGrace: input.heartbeatGrace,
        };
        await updateMonitorGeneral({
          ctx: toServiceCtx(ctx),
          input: serviceInput,
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  updateNotifiers: protectedProcedure
    .meta({ track: Events.UpdateMonitor })
    .input(z.object({ id: z.number(), notifiers: z.array(z.number()) }))
    .mutation(async ({ ctx, input }) => {
      try {
        await updateMonitorNotifiers({
          ctx: toServiceCtx(ctx),
          input: { id: input.id, notifiers: input.notifiers },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  new: protectedProcedure
    .meta({ track: Events.CreateMonitor, trackProps: ["url", "jobType"] })
    .input(newMonitorTRPCInput)
    .mutation(async ({ ctx, input }) => {
      try {
        if (!isSelfHost && !input.skipCheck) {
          const variables = await loadTestVariables(ctx.workspace.id, [
            input.url,
            input.body,
            ...input.headers.map((header) => header.value),
          ]);
          // a target with an unknown key cannot be probed, and saving must not need the key
          const jobType =
            missingTestVariables(input.url, variables).length === 0
              ? input.jobType
              : null;
          if (jobType === "http") {
            await testHttp(
              {
                url: input.url,
                method: input.method,
                headers: input.headers,
                body: input.body,
                assertions: input.assertions.filter(
                  (a) => a.type !== "dnsRecord",
                ),
                region: "ams",
              },
              variables,
            );
          } else if (jobType === "tcp") {
            await testTcp({ url: input.url, region: "ams" }, variables);
          } else if (jobType === "dns") {
            await testDns(
              {
                url: input.url,
                region: "ams",
                assertions: input.assertions.filter(
                  (a) => a.type === "dnsRecord",
                ),
              },
              variables,
            );
          } else if (jobType === "icmp") {
            await testIcmp({ url: input.url, region: "ams" }, variables);
          } else if (jobType === "grpc") {
            await testGrpc(
              {
                url: input.url,
                service: input.grpcService,
                tls: input.grpcTls ?? "tls",
                headers: input.headers,
                region: "ams",
              },
              variables,
            );
          }
        }

        const serviceInput: CreateMonitorInput = {
          name: input.name,
          jobType: input.jobType,
          url: input.url,
          method: input.method,
          headers: input.headers,
          body: input.body,
          assertions: input.assertions,
          active: input.active,
          grpcService: input.grpcService,
          grpcTls: input.grpcTls,
          heartbeatPeriod: input.heartbeatPeriod,
          heartbeatGrace: input.heartbeatGrace,
        };
        return await createMonitor({
          ctx: toServiceCtx(ctx),
          input: serviceInput,
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  heartbeat: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ ctx, input }) => {
      try {
        const serviceCtx = toServiceCtx(ctx);
        const row = await getMonitor({
          ctx: serviceCtx,
          input: { id: input.id },
        });
        // null for the other monitor types, as heartbeatStatus returns []
        if (row.jobType !== "heartbeat") return null;
        const state = await getHeartbeatState({
          ctx: serviceCtx,
          input: { id: input.id },
        });
        return {
          pingUrl: row.heartbeatToken
            ? heartbeatPingUrl(row.heartbeatToken)
            : null,
          period: row.heartbeatPeriod,
          grace: row.heartbeatGrace,
          lastPingAt: state.lastPingAt,
          lastPingKind: state.lastPingKind,
          nextDueAt: state.nextDueAt,
        };
      } catch (err) {
        toTRPCError(err);
      }
    }),

  heartbeatStatus: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ ctx, input }) => {
      try {
        const row = await getMonitor({
          ctx: toServiceCtx(ctx),
          input: { id: input.id },
        });
        if (row.jobType !== "heartbeat") return [];
        const result = await tb.heartbeatStatus45d({
          monitorIds: [String(row.id)],
        });
        return result.data;
      } catch (err) {
        toTRPCError(err);
      }
    }),

  heartbeatPings: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
        kinds: z
          .array(z.enum(["success", "fail"]))
          .max(2)
          .optional(),
        cursor: z.number().int().optional(),
        limit: z.number().int().min(1).max(100).prefault(50),
      }),
    )
    .query(async ({ ctx, input }) => {
      try {
        return await listHeartbeatPings({
          ctx: toServiceCtx(ctx),
          input: {
            monitorId: input.id,
            fromTimestamp: input.from?.getTime(),
            toTimestamp: input.to?.getTime(),
            kinds: input.kinds,
            cursor: input.cursor,
            limit: input.limit,
          },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  regenerateHeartbeatToken: protectedProcedure
    .meta({ track: Events.UpdateMonitor })
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      try {
        await regenerateHeartbeatToken({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),
});
