import { Events } from "@openstatus/analytics";
import {
  ListPrivateLocationsInput,
  createPrivateLocation,
  deletePrivateLocation,
  listPrivateLocations,
  updatePrivateLocation,
} from "@openstatus/services/private-location";
import { z } from "zod";

import { toServiceCtx, toTRPCError } from "../service-adapter";
import { createTRPCRouter, protectedProcedure } from "../trpc";

// How many monitors the location runs: zero is created, not yet used.
const monitorCount = ({ input }: { input: unknown }) => {
  const monitors = (input as { monitors?: unknown } | undefined)?.monitors;
  // The service drops duplicate ids, so count distinct monitors.
  return { monitors: Array.isArray(monitors) ? new Set(monitors).size : 0 };
};

export const privateLocationRouter = createTRPCRouter({
  list: protectedProcedure
    .input(ListPrivateLocationsInput.optional())
    .query(async ({ ctx, input }) => {
      try {
        const { items } = await listPrivateLocations({
          ctx: toServiceCtx(ctx),
          input,
        });
        return items;
      } catch (err) {
        toTRPCError(err);
      }
    }),

  new: protectedProcedure
    .meta({ track: Events.CreatePrivateLocation, trackResult: monitorCount })
    .input(
      z.object({
        name: z.string(),
        monitors: z.array(z.number()),
        token: z.string(),
        metadata: z.record(z.string(), z.string()).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await createPrivateLocation({
          ctx: toServiceCtx(ctx),
          input: {
            name: input.name,
            token: input.token,
            monitors: input.monitors,
            metadata: input.metadata,
          },
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  update: protectedProcedure
    .meta({ track: Events.UpdatePrivateLocation, trackResult: monitorCount })
    .input(
      z.object({
        id: z.number(),
        name: z.string(),
        monitors: z.array(z.number()),
        metadata: z.record(z.string(), z.string()).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await updatePrivateLocation({
          ctx: toServiceCtx(ctx),
          input,
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),

  delete: protectedProcedure
    .meta({
      track: Events.DeletePrivateLocation,
      // Deleting a location that is already gone is a no-op, not a delete.
      trackResult: ({ data }) =>
        (data as { deleted?: boolean } | undefined)?.deleted ? {} : null,
    })
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      try {
        return await deletePrivateLocation({
          ctx: toServiceCtx(ctx),
          input,
        });
      } catch (err) {
        toTRPCError(err);
      }
    }),
});
