import { Events } from "@openstatus/analytics";
import { sendSlaReport } from "@openstatus/emails";
import { resolveDashboardUrl } from "@openstatus/services/incident";
import {
  CreateSlaReportInput,
  DeleteSlaReportInput,
  GetSlaReportInput,
  ListSlaReportsInput,
  PublishSlaReportInput,
  UpdateSlaReportInput,
  createSlaReport,
  deleteSlaReport,
  getSlaReport,
  listSlaReports,
  publishSlaReport,
  updateSlaReport,
} from "@openstatus/services/sla-report";

import { toServiceCtx, toTRPCError } from "../service-adapter";
import { createTRPCRouter, protectedProcedure } from "../trpc";

const DASHBOARD_URL = resolveDashboardUrl({
  nodeEnv: process.env.NODE_ENV,
  override: process.env.DASHBOARD_URL,
});

export const slaReportRouter = createTRPCRouter({
  list: protectedProcedure
    .input(ListSlaReportsInput)
    .query(async ({ ctx, input }) => {
      try {
        return await listSlaReports({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  get: protectedProcedure
    .input(GetSlaReportInput)
    .query(async ({ ctx, input }) => {
      try {
        return await getSlaReport({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  create: protectedProcedure
    .meta({ track: Events.CreateSlaReport, trackProps: ["type", "period"] })
    .input(CreateSlaReportInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await createSlaReport({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  update: protectedProcedure
    .meta({ track: Events.UpdateSlaReport })
    .input(UpdateSlaReportInput)
    .mutation(async ({ ctx, input }) => {
      try {
        return await updateSlaReport({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  delete: protectedProcedure
    .meta({ track: Events.DeleteSlaReport })
    .input(DeleteSlaReportInput)
    .mutation(async ({ ctx, input }) => {
      try {
        await deleteSlaReport({ ctx: toServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  publish: protectedProcedure
    .meta({ track: Events.PublishSlaReport })
    .input(PublishSlaReportInput)
    .mutation(async ({ ctx, input }) => {
      try {
        const report = await publishSlaReport({
          ctx: toServiceCtx(ctx),
          input,
        });
        const snapshot = report.snapshot;
        // best-effort after commit: the report is published either way
        if (snapshot && snapshot.type === "page") {
          try {
            await sendSlaReport({
              to: snapshot.sentTo.map((r) => r.email),
              reportId: report.id,
              period: report.period,
              version: snapshot.version,
              entityName: snapshot.entity.name,
              policyName: snapshot.policy.name,
              target: snapshot.policy.target,
              availability: snapshot.availability,
              downtimeMs: snapshot.downtimeMs,
              met: snapshot.met,
              notes: report.notes,
              outages: snapshot.outages,
              excused: snapshot.excused,
              maintenances: snapshot.maintenances,
              windows: snapshot.windows,
              href: `${DASHBOARD_URL}/status-pages/${report.entityId}/reports/${report.period}`,
            });
          } catch (err) {
            console.error("Failed to send the SLA report email:", err);
          }
        }
        return report;
      } catch (err) {
        toTRPCError(err);
      }
    }),
});
