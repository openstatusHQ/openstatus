import { ConflictError } from "@openstatus/services";
import {
  acknowledgeEscalationRun,
  getEscalationRun,
  getEscalationRunInputSchema,
  listEscalationRunEvents,
  listEscalationRunEventsInputSchema,
  listEscalationRuns,
  resolveEscalationRun,
  transitionEscalationRunInputSchema,
} from "@openstatus/services/escalation";
import type { VerifiedAccessToken } from "@openstatus/services/oauth";
import {
  acknowledgeTestPush,
  acknowledgeTestPushInputSchema,
  getOnCallMobileSession,
  getOnCallMobileSessionInputSchema,
  listMyDevices,
  listPagesInputSchema,
  registerDevice,
  registerDeviceInputSchema,
  reportDeviceState,
  reportDeviceStateInputSchema,
  sendTestPush,
  sendTestPushInputSchema,
  unregisterDevice,
  unregisterDeviceInputSchema,
} from "@openstatus/services/oncall";
import { TRPCError } from "@trpc/server";

import { toMobileServiceCtx, toTRPCError } from "../service-adapter";
import type { Context } from "../trpc";
import { createTRPCRouter, mobileProcedure } from "../trpc";

/**
 * On-call mobile surface. Every procedure is grant-authenticated
 * (`mobileProcedure`); authorization beyond that is the service layer's
 * `requireScope` + feature gates. The RFC 8707 resource
 * (`<issuer>/oncall-mobile`) is the surface's audience; wire shapes are
 * additive-only — clients gate on `getSession`'s app-version payload.
 *
 * Mutations deliberately send no analytics event (`track: false`): the
 * audit row written by the service verb is the record.
 */

type MobileCtx = Context & {
  mobileGrant: VerifiedAccessToken;
  user: { id: number };
  workspace: NonNullable<Context["workspace"]>;
};

/**
 * A lost transition race returns the current page state structurally
 * (`error.data.currentPage` on the wire), mirroring the deleted proto's
 * `PageTransitionConflict` detail — clients must not parse messages.
 */
async function throwTransitionConflict(
  ctx: MobileCtx,
  runId: number,
  err: unknown,
): Promise<never> {
  if (err instanceof ConflictError) {
    try {
      const currentPage = await getEscalationRun({
        ctx: toMobileServiceCtx(ctx),
        input: { runId },
      });
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: err.message,
        cause: { currentPage },
      });
    } catch (loadErr) {
      if (loadErr instanceof TRPCError) throw loadErr;
      toTRPCError(err);
    }
  }
  return toTRPCError(err);
}

export const onCallMobileRouter = createTRPCRouter({
  getSession: mobileProcedure
    .input(getOnCallMobileSessionInputSchema)
    .query(async ({ ctx, input }) => {
      try {
        return await getOnCallMobileSession({
          ctx: toMobileServiceCtx(ctx),
          input,
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  registerDevice: mobileProcedure
    .meta({ track: false })
    .input(registerDeviceInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await registerDevice({ ctx: toMobileServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  reportDeviceState: mobileProcedure
    .meta({ track: false })
    .input(reportDeviceStateInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await reportDeviceState({
          ctx: toMobileServiceCtx(ctx),
          input,
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  unregisterDevice: mobileProcedure
    .meta({ track: false })
    .input(unregisterDeviceInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        await unregisterDevice({ ctx: toMobileServiceCtx(ctx), input });
        return { success: true as const };
      } catch (err) {
        toTRPCError(err);
      }
    }),

  listMyDevices: mobileProcedure.query(async ({ ctx }) => {
    try {
      return await listMyDevices({ ctx: toMobileServiceCtx(ctx) });
    } catch (err) {
      toTRPCError(err);
    }
  }),

  sendTestPush: mobileProcedure
    .meta({ track: false })
    .input(sendTestPushInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await sendTestPush({ ctx: toMobileServiceCtx(ctx), input });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  acknowledgeTestPush: mobileProcedure
    .meta({ track: false })
    .input(acknowledgeTestPushInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await acknowledgeTestPush({
          ctx: toMobileServiceCtx(ctx),
          input,
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  listPages: mobileProcedure
    .input(listPagesInputSchema)
    .query(async ({ ctx, input }) => {
      try {
        const { pagedMe, ...rest } = input ?? {};
        return await listEscalationRuns({
          ctx: toMobileServiceCtx(ctx),
          input: {
            ...rest,
            // Forced server-side: a client-supplied user id is never honored.
            ...(pagedMe ? { pagedUserId: ctx.mobileGrant.userId } : {}),
          },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  getPage: mobileProcedure
    .input(getEscalationRunInputSchema)
    .query(async ({ ctx, input }) => {
      try {
        const svcCtx = toMobileServiceCtx(ctx);
        const [page, events] = await Promise.all([
          getEscalationRun({ ctx: svcCtx, input }),
          listEscalationRunEvents({ ctx: svcCtx, input }),
        ]);
        return { page, events };
      } catch (err) {
        toTRPCError(err);
      }
    }),

  acknowledgePage: mobileProcedure
    .meta({ track: false })
    .input(transitionEscalationRunInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await acknowledgeEscalationRun({
          ctx: toMobileServiceCtx(ctx),
          input: {
            ...input,
            surface:
              input.surface === "mobile_notification"
                ? "mobile_notification"
                : "mobile_app",
          },
        });
      } catch (err) {
        await throwTransitionConflict(ctx, input.runId, err);
      }
    }),

  resolvePage: mobileProcedure
    .meta({ track: false })
    .input(transitionEscalationRunInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await resolveEscalationRun({
          ctx: toMobileServiceCtx(ctx),
          input: {
            ...input,
            surface:
              input.surface === "mobile_notification"
                ? "mobile_notification"
                : "mobile_app",
          },
        });
      } catch (err) {
        await throwTransitionConflict(ctx, input.runId, err);
      }
    }),

  // Kept addressable for the events-only read shape some clients may
  // prefer; `getPage` remains the primary timeline read.
  listPageEvents: mobileProcedure
    .input(listEscalationRunEventsInputSchema)
    .query(async ({ ctx, input }) => {
      try {
        return await listEscalationRunEvents({
          ctx: toMobileServiceCtx(ctx),
          input,
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),
});
