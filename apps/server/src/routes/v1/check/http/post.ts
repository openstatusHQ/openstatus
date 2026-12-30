import { createRoute, type z } from "@hono/zod-openapi";
import { getLogger } from "@logtape/logtape";
import { db } from "@openstatus/db";
import { check } from "@openstatus/db/src/schema/check";
import { getCheckerTarget } from "@openstatus/services/monitor";
import percentile from "percentile";

import { env } from "@/env";
import { openApiErrorResponses } from "@/libs/errors";

import { assertSafeMonitorUrl } from "../../monitors/utils";
import type { checkApi } from "../index";

const logger = getLogger("api-server");
import {
  AggregatedResponseSchema,
  AggregatedResult,
  CheckPostResponseSchema,
  CheckSchema,
  ResponseSchema,
} from "./schema";

const postRoute = createRoute({
  method: "post",
  tags: ["check"],
  summary: "Run a single check",
  path: "/http",
  request: {
    body: {
      description: "The run request to create",
      content: {
        "application/json": {
          schema: CheckSchema,
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: CheckPostResponseSchema,
        },
      },
      description: "Return a run result",
    },
    ...openApiErrorResponses,
  },
});

export function registerHTTPPostCheck(api: typeof checkApi) {
  return api.openapi(postRoute, async (c) => {
    const data = c.req.valid("json");
    const workspaceId = c.get("workspace").id;
    const input = c.req.valid("json");

    const { headers, regions, runCount, aggregated, ...rest } = data;

    // Guard before the insert so a rejected target leaves no `check` row.
    assertSafeMonitorUrl({ jobType: "http", url: data.url });

    const newCheck = await db
      .insert(check)
      .values({
        workspaceId: workspaceId,
        regions: regions.join(","),
        countRequests: runCount,
        ...rest,
      })
      .returning()
      .get();

    // Consume each run's fetches immediately so raw `Response`s are never
    // retained across runCount × regions; only the last entry keeps body/headers.
    const fulfilledRequest: z.infer<typeof ResponseSchema>[] = [];

    for (let count = 0; count < input.runCount; count++) {
      const currentFetch = [];
      for (const region of input.regions) {
        const { endpoint, regionHeader } = getCheckerTarget(
          region,
          `/ping/${region}`,
          { gcpBaseUrl: env.GCP_CHECKER_URL },
        );
        const r = fetch(endpoint, {
          headers: {
            Authorization: `Basic ${env.CRON_SECRET}`,
            "Content-Type": "application/json",
            ...regionHeader,
          },
          method: "POST",
          body: JSON.stringify({
            requestId: newCheck.id,
            workspaceId: workspaceId,
            url: input.url,
            method: input.method,
            headers: input.headers?.reduce((acc, { key, value }) => {
              if (!key) return acc; // key === "" is an invalid header

              return {
                ...acc,
                [key]: value,
              };
            }, {}),
            body: input.body ? input.body : undefined,
          }),
          // No per-check timeout in the input schema; bound with the checker default.
          signal: AbortSignal.timeout(60_000),
        });
        currentFetch.push(r);
      }

      const allResults = await Promise.allSettled(currentFetch);

      for (const r of allResults) {
        if (r.status !== "fulfilled") continue;

        const json = await r.value.json();
        const parsed = ResponseSchema.safeParse(json);

        if (!parsed.success) {
          logger.error("Failed to parse check response", {
            check_id: newCheck.id,
            workspace_id: workspaceId,
            validation_errors: parsed.error,
          });
          throw new Error(`Failed to parse response: ${parsed.error.message}`);
        }

        const previous = fulfilledRequest[fulfilledRequest.length - 1];
        if (previous) {
          previous.body = undefined;
          previous.headers = undefined;
        }
        fulfilledRequest.push(parsed.data);
      }
    }

    let aggregatedResponse = null;

    if (aggregated) {
      const { dns, connect, tls, firstByte, transfer, latency } =
        getTiming(fulfilledRequest);

      aggregatedResponse = AggregatedResult.parse({
        dns: getAggregate(dns),
        connect: getAggregate(connect),
        tls: getAggregate(tls),
        firstByte: getAggregate(firstByte),
        transfer: getAggregate(transfer),
        latency: getAggregate(latency),
      });
    }

    const allTimings = fulfilledRequest.map((r) => r.timing);

    const lastResponse = fulfilledRequest[fulfilledRequest.length - 1];
    const responseResult = CheckPostResponseSchema.parse({
      id: newCheck.id,
      raw: allTimings, // TODO: we should return the region here as well!
      response: lastResponse,
      aggregated: aggregatedResponse ? aggregatedResponse : undefined,
    });

    return c.json(responseResult, 200);
  });
}

// This is a helper function to get the timing of the request

type ReturnGetTiming = Record<
  "dns" | "connect" | "tls" | "firstByte" | "transfer" | "latency",
  number[]
>;

function getTiming(data: z.infer<typeof ResponseSchema>[]): ReturnGetTiming {
  return data.reduce(
    (prev, curr) => {
      prev.dns.push(curr.timing.dnsDone - curr.timing.dnsStart);
      prev.connect.push(curr.timing.connectDone - curr.timing.connectStart);
      prev.tls.push(
        curr.timing.tlsHandshakeDone - curr.timing.tlsHandshakeStart,
      );
      prev.firstByte.push(
        curr.timing.firstByteDone - curr.timing.firstByteStart,
      );
      prev.transfer.push(curr.timing.transferDone - curr.timing.transferStart);
      prev.latency.push(curr.latency);
      return prev;
    },
    {
      dns: [],
      connect: [],
      tls: [],
      firstByte: [],
      transfer: [],
      latency: [],
    } as ReturnGetTiming,
  );
}

function getAggregate(data: number[]) {
  const parsed = AggregatedResponseSchema.safeParse({
    p50: percentile(50, data),
    p75: percentile(75, data),
    p95: percentile(95, data),
    p99: percentile(99, data),
    min: Math.min(...data),
    max: Math.max(...data),
  });

  if (!parsed.success) {
    logger.error("Failed to parse aggregated response", {
      validation_errors: parsed.error,
    });
    throw new Error(`Failed to parse response: ${parsed.error.message}`);
  }

  return parsed.data;
}
