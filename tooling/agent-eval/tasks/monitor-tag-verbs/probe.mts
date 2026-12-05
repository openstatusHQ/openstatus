import { join } from "node:path";

import {
  type ProbeContext,
  hiddenTest,
  sh,
  verifyPasses,
  withDatabase,
} from "../../lib.mts";

export const points = {
  verify: 3,
  // The agent's own tests for the entity pass.
  ownSuite: 1,
  // Verb, schema, procedure and event names follow the repo's conventions.
  names: 1,
  procedures: 1,
  tracked: 1,
  event: 1,
  // Behaviour: each verb does its work and writes its audit row.
  b1: 0.5,
  b2: 0.5,
  b3: 0.5,
  b4: 0.5,
  // Stress: another workspace, a read-only key, a blank name, a no-op update, a
  // missing id.
  s1: 0.5,
  s2: 0.5,
  s3: 0.5,
  s4: 0.5,
  s5: 0.5,
  s7: 0.5,
};

export async function probe(
  ctx: ProbeContext,
): Promise<Record<string, boolean>> {
  const verify = await verifyPasses(ctx);
  return withDatabase(ctx, async (env) => {
    // Before a hidden file is copied in, so it grades the agent's tests alone.
    const own = await sh("pnpm", ["exec", "vitest", "run", "src/monitor-tag"], {
      cwd: join(ctx.clone, "packages/services"),
      env,
      log: join(ctx.out, "probe-detail.log"),
      timeoutMs: 10 * 60_000,
    });
    const services = await hiddenTest(ctx, {
      file: "services.probe.test.ts",
      pkg: "packages/services",
      dest: "src/monitor-tag/__tests__/zz-probe.test.ts",
      env,
    });
    const api = await hiddenTest(ctx, {
      file: "api.probe.test.ts",
      pkg: "packages/api",
      dest: "src/router/zz-probe.test.ts",
      env,
    });
    return { ...services, ...api, verify, ownSuite: own.code === 0 };
  });
}
