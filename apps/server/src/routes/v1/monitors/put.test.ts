import { db, eq } from "@openstatus/db";
import { monitor, monitorStatusTable } from "@openstatus/db/src/schema";
import { createMonitor } from "@openstatus/db/src/test/factories";
import { expect, test } from "vitest";

import { app } from "@/index";

import { MonitorSchema } from "./schema";

test("update the monitor", async () => {
  const res = await app.request("/v1/monitor/1", {
    method: "PUT",
    headers: {
      "x-openstatus-key": "1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: "New Name",
    }),
  });
  const data = await res.json();
  const monitor = MonitorSchema.parse(data);
  expect(res.status).toBe(200);
  expect(monitor.name).toBe("New Name");
});

test("invalid monitor id should return 404", async () => {
  const res = await app.request("/v1/monitor/404", {
    method: "PUT",
    headers: {
      "x-openstatus-key": "1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({/* */}),
  });

  expect(res.status).toBe(404);
});

test("no auth key should return 401", async () => {
  const res = await app.request("/v1/monitor/2", {
    method: "PUT",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify({/* */}),
  });

  expect(res.status).toBe(401);
});

test("changing regions drops the status rows of removed regions", async () => {
  const row = await createMonitor(1, { regions: "ams,iad", active: true });
  await db
    .insert(monitorStatusTable)
    .values([
      { monitorId: row.id, region: "ams", status: "error" },
      { monitorId: row.id, region: "iad", status: "error" },
    ])
    .run();

  try {
    const res = await app.request(`/v1/monitor/${row.id}`, {
      method: "PUT",
      headers: {
        "x-openstatus-key": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ regions: ["iad", "gru"] }),
    });
    expect(res.status).toBe(200);

    const rows = await db
      .select({ region: monitorStatusTable.region })
      .from(monitorStatusTable)
      .where(eq(monitorStatusTable.monitorId, row.id))
      .all();
    expect(rows.map((r) => r.region)).toEqual(["iad"]);
  } finally {
    await db.delete(monitor).where(eq(monitor.id, row.id)).run();
  }
});
