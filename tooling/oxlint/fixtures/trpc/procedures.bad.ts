declare const z: any;
declare const Events: any;
declare const protectedProcedure: any;
declare const createTRPCRouter: (routes: object) => object;

export const badRouter = createTRPCRouter({
  new: protectedProcedure // expect: trpc-procedure-verbs
    .meta({ track: Events.CreateWidget })
    .input(z.object({ name: z.string() })) // expect: trpc-input-is-named-schema
    .mutation(() => null),

  setStatus: protectedProcedure // expect: trpc-procedure-verbs
    .meta({ track: Events.UpdateWidget })
    .mutation(() => null),

  upsert: protectedProcedure.mutation(() => null), // expect: trpc-procedure-verbs, expect: trpc-mutation-is-tracked

  update: protectedProcedure
    .meta({ trackProps: ["id"] })
    .input(z.number()) // expect: trpc-input-is-named-schema
    .mutation(() => null), // expect: trpc-mutation-is-tracked
});
