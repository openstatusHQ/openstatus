import {
  Events,
  PlausibleGoals,
  setupAnalytics,
  trackPlausibleGoal,
} from "@openstatus/analytics";
import { incrWithTtl, redis } from "@openstatus/upstash";
import { TRPCError } from "@trpc/server";
import { after } from "next/server.js";
import { z } from "zod";

import { createTRPCRouter, protectedProcedure, publicProcedure } from "../trpc";

const stepStatus = z.enum(["completed", "skipped", "none"]);

const CheckoutCompletedInput = z.object({ kind: z.enum(["upgrade", "trial"]) });

// Tracking-only procedures for UI moments with no mutation of their own.
// Server-side so the events carry user, workspace and plan like every other.
export const trackRouter = createTRPCRouter({
  onboardingSkip: protectedProcedure
    .meta({ track: Events.SkipOnboarding, trackProps: ["step"] })
    .input(z.object({ step: z.enum(["monitor", "page"]) }))
    .mutation(() => ({ ok: true })),

  onboardingComplete: protectedProcedure
    .meta({
      track: Events.CompleteOnboarding,
      trackProps: ["monitor", "page"],
    })
    .input(z.object({ monitor: stepStatus, page: stepStatus }))
    .mutation(() => ({ ok: true })),

  agentPromptCopied: protectedProcedure
    .meta({ track: Events.CopyAgentPrompt, trackProps: ["source", "prompt"] })
    .input(
      z.object({
        prompt: z.enum(["setup", "ask"]),
        source: z.enum([
          "onboarding",
          "overview",
          "help",
          "command-menu",
          "agents",
          "checklist",
        ]),
      }),
    )
    .mutation(() => ({ ok: true })),

  // The return from Stripe Checkout, forwarded to Plausible with the visitor's
  // own request: its goals need the visitor's IP and user agent, which the
  // Stripe webhook does not have. OpenPanel counts the same moment from the
  // webhook (`trial_started`, `subscription_started`), so no event here.
  checkoutCompleted: protectedProcedure
    .meta({ track: false })
    .input(CheckoutCompletedInput)
    .mutation(({ ctx, input }) => {
      const headers = ctx.req?.headers;
      if (headers && process.env.NODE_ENV !== "test") {
        const host = headers.get("x-forwarded-host") ?? headers.get("host");
        after(() =>
          trackPlausibleGoal({
            goal:
              input.kind === "trial"
                ? PlausibleGoals.StartTrial
                : PlausibleGoals.Upgrade,
            url: `https://${host}/settings/billing`,
            headers,
          }),
        );
      }
      return { ok: true };
    }),

  // Anonymous marketing-site event; `.meta({ track })` only runs on
  // protectedProcedure, so this tracks by hand like the play/* routes.
  contentCopied: publicProcedure
    .input(
      z.object({
        kind: z.enum(["link", "markdown", "prompt", "handoff"]),
        path: z.string().max(512),
        agent: z.enum(["claude", "chatgpt", "cursor"]).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Unauthenticated, so the IP is the only handle on a flood of events.
      const ip =
        ctx.req?.headers.get("x-real-ip") ??
        ctx.req?.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
      if (ip) {
        // Best-effort tracking: a Redis outage drops the limiter, not the event.
        let count = 0;
        try {
          [count] = await incrWithTtl(
            redis,
            [`ratelimit:track:content-copied:${ip}`],
            60,
          );
        } catch (error) {
          console.error("contentCopied rate limit unavailable", error);
        }
        if (count > 20) throw new TRPCError({ code: "TOO_MANY_REQUESTS" });
      }
      after(async () => {
        const analytics = await setupAnalytics({ source: "web" });
        await analytics.track({ ...Events.ContentCopied, ...input });
      });
      return { ok: true };
    }),
});
