declare const z: any;
declare const Events: any;
declare const CreateWidgetInput: any;
declare const protectedProcedure: any;
declare const publicProcedure: any;
declare const createTRPCRouter: (routes: object) => object;

export const goodRouter = createTRPCRouter({
  list: protectedProcedure.query(() => []),

  create: protectedProcedure
    .meta({ track: Events.CreateWidget, trackProps: ["name"] })
    .input(CreateWidgetInput)
    .mutation(() => null),

  update: protectedProcedure
    .meta({ track: false })
    .input(CreateWidgetInput.pick({ name: true }))
    .mutation(() => null),

  // Not a verb the rule knows as drift, and a real state change.
  resolve: protectedProcedure
    .meta({ track: Events.ResolveWidget })
    .mutation(() => null),

  settings: protectedProcedure.query(() => null),

  // The tracking middleware does not run here, so there is nothing to declare.
  subscribe: publicProcedure.input(CreateWidgetInput).mutation(() => null),
});

// `z` outside a procedure chain is not an input.
export const schema = z.object({ input: z.string() });
