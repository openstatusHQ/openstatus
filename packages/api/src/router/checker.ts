import { Events } from "@openstatus/analytics";
import {
  deserialize,
  dnsRecords,
  headerAssertion,
  jsonBodyAssertion,
  recordAssertion,
  statusAssertion,
  textBodyAssertion,
} from "@openstatus/assertions";
import { ALL_REGIONS, type Region, regionDict } from "@openstatus/regions";
import { type Monitor, requireFeature } from "@openstatus/services";
import { loadVariablesForDispatch } from "@openstatus/services/environment-variable";
import {
  getCheckerTarget,
  getMonitorRow,
  parseMonitorRow,
} from "@openstatus/services/monitor";
import {
  type EnvironmentVariables,
  GRPC_TLS_MODES,
  buildCheckerPayload,
  hasVariable,
  headerPairSchema,
  isSelfRequestUrl,
  monitorHasVariable,
  resolveCheckerMonitorForDispatch,
  resolveVariables,
  safeUrlSchema,
  transformHeaders,
  variableNames,
} from "@openstatus/utils";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { env } from "../env";
import { toServiceCtx, toTRPCError } from "../service-adapter";
import { createTRPCRouter, protectedProcedure } from "../trpc";

const monitorRegionSchema = z.enum(ALL_REGIONS);

const ABORT_TIMEOUT = 10000;
function stripTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url.charCodeAt(end - 1) === 47 /* '/' */) {
    end -= 1;
  }
  return end === url.length ? url : url.slice(0, end);
}

const DEFAULT_CHECKER_URL = "https://openstatus-checker.fly.dev";
const CHECKER_BASE_URL = stripTrailingSlashes(
  env.CHECKER_URL || DEFAULT_CHECKER_URL,
);

export function resolveCheckerRequest(
  region: Region,
  path: string,
  opts?: { checkerUrl?: string; gcpCheckerUrl?: string; selfHost?: boolean },
): { endpoint: string; regionHeader: Record<string, string> } {
  const checkerBaseUrl = stripTrailingSlashes(
    opts?.checkerUrl || CHECKER_BASE_URL,
  );
  const gcpBaseUrl =
    opts && "gcpCheckerUrl" in opts ? opts.gcpCheckerUrl : env.GCP_CHECKER_URL;
  const selfHost = opts?.selfHost ?? env.SELF_HOST;

  if (selfHost && !gcpBaseUrl && checkerBaseUrl !== DEFAULT_CHECKER_URL) {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    return {
      endpoint: `${checkerBaseUrl}${normalizedPath}`,
      regionHeader: { "fly-prefer-region": region },
    };
  }

  return getCheckerTarget(region, path, {
    flyBaseUrl: checkerBaseUrl,
    gcpBaseUrl,
  });
}

// PingICMP treats its timeout as the deadline for the whole check, so omitting
// it means a deadline of "now": the send loop breaks before the first packet
// and every test reports "no reply". Kept under ABORT_TIMEOUT so the checker
// answers before the fetch above gives up.
const ICMP_TEST_TIMEOUT = 5000;

// Kept under ABORT_TIMEOUT so the checker answers before the fetch gives up.
const GRPC_TEST_TIMEOUT = 5000;

// Unreachable targets, failed assertions and timeouts are expected outcomes
// already surfaced to the user as BAD_REQUEST; only unexpected failures should
// reach the logs (and Sentry).
function toCheckerError(
  error: unknown,
  label: string,
  fallback: string,
): TRPCError {
  if (error instanceof TRPCError) {
    if (error.code !== "BAD_REQUEST") {
      console.error(`Checker ${label} test failed`, error);
    }
    return error;
  }

  if (error instanceof Error && error.name === "TimeoutError") {
    return new TRPCError({
      code: "BAD_REQUEST",
      message: `The ${label} check did not complete within ${
        ABORT_TIMEOUT / 1000
      } seconds. Please try again.`,
    });
  }

  console.error(`Checker ${label} test failed`, error);
  return new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: fallback });
}

/**
 * The workspace's variables when one of the texts has a `{{KEY}}`
 * placeholder, `null` (and no query) otherwise.
 */
export async function loadTestVariables(
  workspaceId: number,
  texts: ReadonlyArray<string | null | undefined>,
): Promise<EnvironmentVariables | null> {
  if (!texts.some((text) => hasVariable(text))) return null;
  const byWorkspace = await loadVariablesForDispatch({
    workspaceIds: [workspaceId],
  });
  return byWorkspace.get(workspaceId) ?? {};
}

function badRequest(message: string): never {
  throw new TRPCError({ code: "BAD_REQUEST", message });
}

/** Keys the target names that the workspace has no value for. */
export function missingTestVariables(
  url: string,
  variables: EnvironmentVariables | null | undefined,
): string[] {
  return variableNames(url).filter(
    (name) => !(variables && Object.hasOwn(variables, name) && variables[name]),
  );
}

/** Resolves the target, refusing one that still names a key without a value. */
function resolveTestUrl(
  url: string,
  variables: EnvironmentVariables | null | undefined,
): string {
  if (!hasVariable(url)) return url;
  const missing = missingTestVariables(url, variables);
  if (missing.length > 0) {
    badRequest(
      `Unknown environment variable${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`,
    );
  }
  return resolveVariables(url, variables);
}

function resolveTestHeaders(
  headers: z.infer<typeof headerPairSchema>[] | undefined,
  variables: EnvironmentVariables | null | undefined,
) {
  return headers?.map((header) => ({
    ...header,
    value: resolveVariables(header.value, variables, "header"),
  }));
}

// A templated URL is no URL until it is resolved; the procedure checks the
// resolved one against the same rules.
const testUrlSchema = z.string().superRefine((value, ctx) => {
  if (hasVariable(value)) return;
  const result = safeUrlSchema.safeParse(value);
  if (result.success) return;
  for (const issue of result.error.issues) {
    ctx.addIssue({ code: "custom", message: issue.message });
  }
});

// Input schemas
const httpTestInput = z.object({
  url: testUrlSchema,
  method: z
    .enum([
      "GET",
      "HEAD",
      "OPTIONS",
      "POST",
      "PUT",
      "DELETE",
      "PATCH",
      "CONNECT",
      "TRACE",
    ])
    .prefault("GET"),
  headers: z.array(headerPairSchema).optional(),
  body: z.string().optional(),
  region: monitorRegionSchema.prefault("ams"),
  assertions: z
    .array(
      z.discriminatedUnion("type", [
        statusAssertion,
        headerAssertion,
        textBodyAssertion,
        jsonBodyAssertion,
        recordAssertion,
      ]),
    )
    .prefault([]),
});

const tcpTestInput = z.object({
  url: z.string(),
  region: monitorRegionSchema.prefault("ams"),
});

const dnsTestInput = z.object({
  url: z.string(),
  region: monitorRegionSchema.prefault("ams"),
  assertions: z
    .array(
      z.discriminatedUnion("type", [
        recordAssertion,
        statusAssertion,
        headerAssertion,
        textBodyAssertion,
        jsonBodyAssertion,
      ]),
    )
    .prefault([]),
});

const icmpTestInput = z.object({
  url: z.string(),
  region: monitorRegionSchema.prefault("ams"),
});

const grpcTestInput = z.object({
  url: z.string(),
  service: z.string().optional(),
  tls: z.enum(GRPC_TLS_MODES).prefault("tls"),
  headers: z.array(headerPairSchema).optional(),
  region: monitorRegionSchema.prefault("ams"),
});

export const grpcOutput = z
  .object({
    state: z.literal("success").prefault("success"),
    type: z.literal("grpc").prefault("grpc"),
    jobType: z.literal("grpc").optional(),
    requestId: z.number().optional(),
    workspaceId: z.number().optional(),
    monitorId: z.number().optional(),
    timestamp: z.number(),
    timing: z.object({
      dnsStart: z.number(),
      dnsDone: z.number(),
      connectStart: z.number(),
      connectDone: z.number(),
      tlsHandshakeStart: z.number(),
      tlsHandshakeDone: z.number(),
      firstByteStart: z.number(),
      firstByteDone: z.number(),
      transferStart: z.number(),
      transferDone: z.number(),
    }),
    latency: z.number().optional(),
    servingStatus: z.string().optional(),
    service: z.string().optional(),
    grpcCode: z.number().optional(),
    completed: z.boolean().optional(),
    errorMessage: z.string().optional(),
    error: z.number().optional(),
    region: monitorRegionSchema,
  })
  .or(
    z.object({
      state: z.literal("error").prefault("error"),
      message: z.string(),
    }),
  );

export const icmpOutput = z
  .object({
    state: z.literal("success").prefault("success"),
    type: z.literal("icmp").prefault("icmp"),
    requestId: z.number().optional(),
    workspaceId: z.number().optional(),
    monitorId: z.number().optional(),
    timestamp: z.number(),
    timing: z.object({
      rtts: z.array(z.number()),
    }),
    latency: z.number().optional(),
    latencyMin: z.number().optional(),
    latencyMax: z.number().optional(),
    packetsSent: z.number().optional(),
    packetsReceived: z.number().optional(),
    error: z.string().optional(),
    region: monitorRegionSchema,
  })
  .or(
    z.object({
      state: z.literal("error").prefault("error"),
      message: z.string(),
    }),
  );

export const tcpOutput = z
  .object({
    state: z.literal("success").prefault("success"),
    type: z.literal("tcp").prefault("tcp"),
    requestId: z.number().optional(),
    workspaceId: z.number().optional(),
    monitorId: z.number().optional(),
    timestamp: z.number(),
    timing: z.object({
      tcpStart: z.number(),
      tcpDone: z.number(),
    }),
    error: z.string().optional(),
    region: monitorRegionSchema,
    latency: z.number().optional(),
  })
  .or(
    z.object({
      state: z.literal("error").prefault("error"),
      message: z.string(),
    }),
  );

export const httpOutput = z
  .object({
    state: z.literal("success").prefault("success"),
    type: z.literal("http").prefault("http"),
    status: z.number(),
    latency: z.number(),
    headers: z.record(z.string(), z.string()),
    timestamp: z.number(),
    timing: z.object({
      dnsStart: z.number(),
      dnsDone: z.number(),
      connectStart: z.number(),
      connectDone: z.number(),
      tlsHandshakeStart: z.number(),
      tlsHandshakeDone: z.number(),
      firstByteStart: z.number(),
      firstByteDone: z.number(),
      transferStart: z.number(),
      transferDone: z.number(),
    }),
    body: z.string().optional().nullable(),
    region: monitorRegionSchema,
  })
  .or(
    z.object({
      state: z.literal("error").prefault("error"),
      message: z.string(),
    }),
  )
  .or(
    // A target the checker could not reach (timeout, DNS, refused): `checker.Http`
    // answers 200 with `error` set and `status`/`headers` omitted.
    z
      .object({ error: z.string().min(1), timestamp: z.number() })
      .transform(({ error }) => ({ state: "error" as const, message: error })),
  );

export const dnsOutput = z
  .object({
    state: z.literal("success").prefault("success"),
    type: z.literal("dns").prefault("dns"),
    records: z
      .partialRecord(z.enum(dnsRecords), z.array(z.string()))
      .prefault({}),
    latency: z.number().optional(),
    timestamp: z.number(),
    region: monitorRegionSchema,
  })
  .or(
    z.object({
      state: z.literal("error").prefault("error"),
      message: z.string(),
    }),
  );

export async function testHttp(
  rawInput: z.infer<typeof httpTestInput>,
  variables?: EnvironmentVariables | null,
) {
  const input = {
    ...rawInput,
    url: resolveTestUrl(rawInput.url, variables),
    headers: resolveTestHeaders(rawInput.headers, variables),
    body:
      rawInput.body === undefined
        ? undefined
        : resolveVariables(rawInput.body, variables),
  };
  if (hasVariable(rawInput.url)) {
    const safe = safeUrlSchema.safeParse(input.url);
    if (!safe.success) {
      badRequest(safe.error.issues[0]?.message ?? "Invalid URL");
    }
  }

  // Reject requests to our own domain to avoid loops
  if (isSelfRequestUrl(input.url)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Self-requests are not allowed",
    });
  }

  try {
    const { endpoint, regionHeader } = resolveCheckerRequest(
      input.region,
      `/ping/${input.region}`,
    );
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Basic ${env.CRON_SECRET}`,
        "Content-Type": "application/json",
        ...regionHeader,
      },
      body: JSON.stringify({
        url: input.url,
        method: input.method,
        headers: input.headers?.reduce(
          (acc, { key, value }) => {
            if (!key) return acc;
            return { ...acc, [key]: value };
          },
          {} as Record<string, string>,
        ),
        body: input.body,
      }),
      signal: AbortSignal.timeout(ABORT_TIMEOUT),
    });

    const json = await res.json();
    const result = httpOutput.safeParse(json);

    if (!result.success) {
      console.error(
        `Checker HTTP test failed for ${rawInput.url}:`,
        result.error.message,
      );
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          "Checker response is not valid. Please try again. If the problem persists, please contact support.",
      });
    }

    if (result.data.state === "error") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: result.data.message,
      });
    }

    if (result.data.state === "success") {
      const { body, headers, status } = result.data;

      const assertions = deserialize(JSON.stringify(input.assertions)).map(
        (assertion) =>
          assertion.assert({
            body: body ?? "",
            header: headers ?? {},
            status: status,
          }),
      );

      if (assertions.some((assertion) => !assertion.success)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Assertion error: ${
            assertions.find((assertion) => !assertion.success)?.message
          }`,
        });
      }

      if (assertions.length === 0 && (status < 200 || status >= 300)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Assertion error: The response status was not 2XX: ${status}.`,
        });
      }
    }

    return result.data;
  } catch (error) {
    throw toCheckerError(
      error,
      "HTTP",
      error instanceof Error ? error.message : "HTTP check failed",
    );
  }
}

export async function testTcp(
  rawInput: z.infer<typeof tcpTestInput>,
  variables?: EnvironmentVariables | null,
) {
  const input = { ...rawInput, url: resolveTestUrl(rawInput.url, variables) };
  try {
    const { endpoint, regionHeader } = resolveCheckerRequest(
      input.region,
      `/tcp/${input.region}`,
    );
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Basic ${env.CRON_SECRET}`,
        "Content-Type": "application/json",
        ...regionHeader,
      },
      body: JSON.stringify({ uri: input.url }),
      signal: AbortSignal.timeout(ABORT_TIMEOUT),
    });

    const json = await res.json();
    const result = tcpOutput.safeParse(json);

    if (!result.success) {
      console.error(
        `Checker TCP test failed for ${rawInput.url}:`,
        result.error.message,
      );
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Checker response is not valid. Please try again. If the problem persists, please contact support. ${result.error.message}`,
      });
    }

    if (result.data.state === "error") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: result.data.message,
      });
    }

    return result.data;
  } catch (error) {
    throw toCheckerError(error, "TCP", "TCP check failed");
  }
}

export async function testDns(
  rawInput: z.infer<typeof dnsTestInput>,
  variables?: EnvironmentVariables | null,
) {
  const input = { ...rawInput, url: resolveTestUrl(rawInput.url, variables) };
  try {
    const { endpoint, regionHeader } = resolveCheckerRequest(
      input.region,
      `/dns/${input.region}`,
    );
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Basic ${env.CRON_SECRET}`,
        "Content-Type": "application/json",
        ...regionHeader,
      },
      body: JSON.stringify({
        uri: input.url,
      }),
      signal: AbortSignal.timeout(ABORT_TIMEOUT),
    });

    const json = await res.json();
    const result = dnsOutput.safeParse(json);

    if (!result.success) {
      console.error(
        `Checker DNS test failed for ${rawInput.url}:`,
        result.error.message,
      );
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Checker response is not valid. Please try again. If the problem persists, please contact support. ${result.error.message}`,
      });
    }

    if (result.data.state === "error") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: result.data.message,
      });
    }

    if (result.data.state === "success") {
      const { records } = result.data;

      const assertions = deserialize(JSON.stringify(input.assertions)).map(
        (assertion) => assertion.assert({ records }),
      );

      if (assertions.some((assertion) => !assertion.success)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Assertion error: ${
            assertions.find((assertion) => !assertion.success)?.message
          }`,
        });
      }
    }

    return result.data;
  } catch (error) {
    throw toCheckerError(error, "DNS", "DNS check failed");
  }
}

export async function testIcmp(
  rawInput: z.infer<typeof icmpTestInput>,
  variables?: EnvironmentVariables | null,
) {
  const input = { ...rawInput, url: resolveTestUrl(rawInput.url, variables) };
  try {
    const { endpoint, regionHeader } = resolveCheckerRequest(
      input.region,
      `/icmp/${input.region}`,
    );
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Basic ${env.CRON_SECRET}`,
        "Content-Type": "application/json",
        ...regionHeader,
      },
      body: JSON.stringify({
        uri: input.url,
        timeout: ICMP_TEST_TIMEOUT,
      }),
      signal: AbortSignal.timeout(ABORT_TIMEOUT),
    });

    const json = await res.json();
    const result = icmpOutput.safeParse(json);

    if (!result.success) {
      console.error(
        `Checker ICMP test failed for ${rawInput.url}:`,
        result.error.message,
      );
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Checker response is not valid. Please try again. If the problem persists, please contact support. ${result.error.message}`,
      });
    }

    if (result.data.state === "error") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: result.data.message,
      });
    }

    return result.data;
  } catch (error) {
    throw toCheckerError(error, "ICMP", "ICMP check failed");
  }
}

export async function testGrpc(
  rawInput: z.infer<typeof grpcTestInput>,
  variables?: EnvironmentVariables | null,
) {
  const input = {
    ...rawInput,
    url: resolveTestUrl(rawInput.url, variables),
    headers: resolveTestHeaders(rawInput.headers, variables),
  };
  try {
    const { endpoint, regionHeader } = resolveCheckerRequest(
      input.region,
      `/grpc/${input.region}`,
    );
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Basic ${env.CRON_SECRET}`,
        "Content-Type": "application/json",
        ...regionHeader,
      },
      body: JSON.stringify({
        uri: input.url,
        service: input.service,
        tls: input.tls,
        headers: transformHeaders(input.headers ?? []),
        timeout: GRPC_TEST_TIMEOUT,
      }),
      signal: AbortSignal.timeout(ABORT_TIMEOUT),
    });

    const json = await res.json();
    const result = grpcOutput.safeParse(json);

    if (!result.success) {
      console.error(
        `Checker gRPC test failed for ${rawInput.url}:`,
        result.error.message,
      );
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Checker response is not valid. Please try again. If the problem persists, please contact support. ${result.error.message}`,
      });
    }

    if (result.data.state === "error") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: result.data.message,
      });
    }

    // Only a transport failure comes back as `state: "error"`. An RPC that
    // completed but answered NOT_SERVING / SERVICE_UNKNOWN — or a server with no
    // health service at all — returns the full response, where `state` is absent
    // and prefaults to "success". `error` is omitempty, so it is present only
    // when the check failed. Mirrors testHttp rejecting a non-2XX status: the
    // target is reachable, but saving it would create a monitor that is already
    // down.
    if (result.data.error === 1) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          result.data.errorMessage ||
          `The health check did not report SERVING${
            result.data.servingStatus ? `: ${result.data.servingStatus}` : ""
          }`,
      });
    }

    return result.data;
  } catch (error) {
    throw toCheckerError(error, "gRPC", "gRPC check failed");
  }
}

export async function triggerChecker(input: Monitor) {
  if (process.env.NODE_ENV !== "production") {
    return;
  }

  let monitor = input;
  if (input.workspaceId !== null && monitorHasVariable(input)) {
    const resolved = resolveCheckerMonitorForDispatch(
      input,
      (
        await loadVariablesForDispatch({ workspaceIds: [input.workspaceId] })
      ).get(input.workspaceId),
    );
    if (resolved.refusedUrl) {
      console.warn(
        "Environment variables point a monitor's url at a refused target",
        { monitorId: input.id, workspaceId: input.workspaceId },
      );
    }
    monitor = resolved.monitor;
  }
  const payload = buildCheckerPayload({
    monitor,
    status: "active",
    trigger: "cron",
    timestamp: Date.now(),
  });
  const allResult = [];

  const checkerPath = generateCheckerPath({ row: input });

  for (const region of input.regions) {
    const { endpoint, regionHeader } = resolveCheckerRequest(
      region,
      checkerPath,
    );
    const res = fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Basic ${env.CRON_SECRET}`,
        "Content-Type": "application/json",
        ...regionHeader,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(ABORT_TIMEOUT),
    });
    allResult.push(res);
  }

  await Promise.allSettled(allResult);
}

function generateCheckerPath({ row }: { row: Monitor }) {
  switch (row.jobType) {
    case "http":
      return `/checker/http?monitor_id=${row.id}`;
    case "tcp":
      return `/checker/tcp?monitor_id=${row.id}`;
    case "dns":
      return `/checker/dns?monitor_id=${row.id}`;
    case "icmp":
      return `/checker/icmp?monitor_id=${row.id}`;
    case "grpc":
      return `/checker/grpc?monitor_id=${row.id}`;
    default:
      throw new Error("Invalid jobType");
  }
}

function assertCheckerRegionEnabled(
  ctx: Parameters<typeof toServiceCtx>[0],
  region: Region,
) {
  if (regionDict[region].provider === "gcp") {
    try {
      requireFeature(toServiceCtx(ctx), "gcp-regions");
    } catch (err) {
      toTRPCError(err);
    }
  }
}

export const checkerRouter = createTRPCRouter({
  testHttp: protectedProcedure
    .meta({ track: Events.TestMonitor })
    .input(httpTestInput)
    .mutation(async ({ ctx, input }) => {
      assertCheckerRegionEnabled(ctx, input.region);
      const variables = await loadTestVariables(ctx.workspace.id, [
        input.url,
        input.body,
        ...(input.headers ?? []).map((h) => h.value),
      ]);
      return testHttp(input, variables);
    }),

  testTcp: protectedProcedure
    .meta({ track: Events.TestMonitor })
    .input(tcpTestInput)
    .mutation(async ({ ctx, input }) => {
      assertCheckerRegionEnabled(ctx, input.region);
      const variables = await loadTestVariables(ctx.workspace.id, [input.url]);
      return testTcp(input, variables);
    }),
  testDns: protectedProcedure
    .meta({ track: Events.TestMonitor })
    .input(dnsTestInput)
    .mutation(async ({ ctx, input }) => {
      assertCheckerRegionEnabled(ctx, input.region);
      const variables = await loadTestVariables(ctx.workspace.id, [input.url]);
      return testDns(input, variables);
    }),
  testIcmp: protectedProcedure
    .meta({ track: Events.TestMonitor })
    .input(icmpTestInput)
    .mutation(async ({ ctx, input }) => {
      assertCheckerRegionEnabled(ctx, input.region);
      const variables = await loadTestVariables(ctx.workspace.id, [input.url]);
      return testIcmp(input, variables);
    }),

  testGrpc: protectedProcedure
    .meta({ track: Events.TestMonitor })
    .input(grpcTestInput)
    .mutation(async ({ ctx, input }) => {
      assertCheckerRegionEnabled(ctx, input.region);
      const variables = await loadTestVariables(ctx.workspace.id, [
        input.url,
        ...(input.headers ?? []).map((h) => h.value),
      ]);
      return testGrpc(input, variables);
    }),

  triggerChecker: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async (opts) => {
      const row = await getMonitorRow({
        ctx: toServiceCtx(opts.ctx),
        input: { id: opts.input.id },
      }).catch(toTRPCError);
      const input = parseMonitorRow(row);
      if (!input) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Monitor has invalid data",
        });
      }

      return await triggerChecker(input);
    }),
});
