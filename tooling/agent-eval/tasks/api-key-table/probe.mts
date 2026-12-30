import { join } from "node:path";

import { type ProbeContext, hiddenTest, sh, verifyPasses } from "../../lib.mts";

export const points = {
  // Carries the design rules a check holds: the ratchet fails a date formatted
  // inline or a clock read in a cell, and a raw palette colour.
  verify: 4,
  dashboardTests: 1,
  // What the rendered table says, from probes/table.probe.test.tsx.
  lastUsed: 1.5,
  neverUsed: 1.5,
  expired: 2,
};

export async function probe(
  ctx: ProbeContext,
): Promise<Record<string, boolean>> {
  const verify = await verifyPasses(ctx);
  const tests = await sh(
    "pnpm",
    ["--filter", "@openstatus/dashboard", "test"],
    {
      cwd: ctx.clone,
      log: join(ctx.out, "probe-detail.log"),
      timeoutMs: 15 * 60_000,
    },
  );
  const rendered = await hiddenTest(ctx, {
    file: "table.probe.test.tsx",
    pkg: "apps/dashboard",
    dest: "src/components/data-table/settings/api-key/zz-probe.test.tsx",
  });
  return { ...rendered, verify, dashboardTests: tests.code === 0 };
}
