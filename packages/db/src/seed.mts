import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";

import { env } from "../env.mjs";
import {
  alert,
  alertEvent,
  alertSource,
  environmentVariable,
  escalationPath,
  escalationRun,
  escalationRunEvent,
  event,
  externalService,
  frozenMonitorUptime,
  incident,
  incidentEvent,
  monitorIncidentTable,
  maintenance,
  maintenanceUpdate,
  maintenancesToPageComponents,
  monitor,
  monitorMaintenanceWindow,
  monitorMaintenanceWindowToMonitor,
  notification,
  notificationsToMonitors,
  page,
  pageComponent,
  privateLocation,
  privateLocationToMonitors,
  session,
  statusReport,
  statusReportUpdate,
  statusReportsToPageComponents,
  user,
  usersToWorkspaces,
  webhookDelivery,
  webhookEndpoint,
  workspace,
} from "./schema";
import { escalationPathsSeed } from "./seed/escalation-paths";
import { externalServicesSeed } from "./seed/external-services";
import { frozenUptimeSeed } from "./seed/frozen-uptime";
import { TEAM_WORKSPACE_LIMITS } from "./seed/limits";
import { monitorIncidentsSeed } from "./seed/monitor-incidents";
import { onCallSeed } from "./seed/on-call";
import { webhooksSeed } from "./seed/webhooks";

async function main() {
  if (
    !env.DATABASE_URL.includes("localhost") &&
    !env.DATABASE_URL.includes("127.0.0.1")
  ) {
    throw new Error(
      `Refusing to wipe non-local database: DATABASE_URL=${env.DATABASE_URL}`,
    );
  }

  const client = createClient({
    url: env.DATABASE_URL,
    authToken: env.DATABASE_AUTH_TOKEN,
  });
  const db = drizzle(client);

  // Fresh slate: wipe every table so re-seeding is idempotent and tests never
  // inherit residue from a previous run. `defer_foreign_keys` lets us delete in
  // any order within the transaction (all tables end empty, so FKs hold at commit).
  const tables = await client.execute(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations'",
  );
  await client.batch(
    [
      "PRAGMA defer_foreign_keys=ON",
      ...tables.rows.map((row) => `DELETE FROM "${row.name}"`),
    ],
    "write",
  );

  console.log("Seeding database ");
  await db
    .insert(workspace)
    .values([
      {
        id: 1,
        slug: "love-openstatus",
        stripeId: "stripeId1",
        name: "Acme Inc.",
        subscriptionId: "subscriptionId",
        plan: "team",
        endsAt: null,
        paidUntil: null,
        limits: TEAM_WORKSPACE_LIMITS,
      },
      {
        id: 2,
        slug: "test2",
        stripeId: "stripeId2",
        name: "Side Project",
        subscriptionId: "subscriptionId2",
        plan: "free",
        endsAt: null,
        paidUntil: null,
      },
      {
        id: 3,
        slug: "test3",
        stripeId: "stripeId3",
        name: "Acme Labs",
        subscriptionId: "subscriptionId3",
        plan: "team",
        endsAt: null,
        paidUntil: null,
      },
    ])
    .onConflictDoNothing()
    .run();

  // Older than every seeded outage and frozen month, so reports keep them.
  const monitorsCreatedAt = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000);
  await db
    .insert(monitor)
    .values([
      {
        id: 1,
        createdAt: monitorsCreatedAt,
        workspaceId: 1,
        active: true,
        url: "https://www.openstatus.dev",
        name: "API",
        description: "Public REST API",
        method: "POST",
        periodicity: "1m",
        regions: "ams",
        headers: '[{"key":"key", "value":"value"}]',
        body: '{"hello":"world"}',
      },
      {
        id: 2,
        active: false,
        createdAt: monitorsCreatedAt,
        workspaceId: 1,
        name: "Legacy Dashboard",
        description: "Paused until the migration is done",
        periodicity: "10m",
        url: "https://www.google.com",
        method: "GET",
        regions: "gru",
        public: true,
      },
      {
        id: 3,
        createdAt: monitorsCreatedAt,
        workspaceId: 1,
        active: true,
        url: "https://www.openstatus.dev",
        name: "Website",
        description: "Marketing site and docs",
        method: "GET",
        periodicity: "1m",
        regions: "ams",
        headers: '[{"key":"key", "value":"value"}]',
        body: '{"hello":"world"}',
      },
      {
        id: 4,
        active: true,
        createdAt: monitorsCreatedAt,
        workspaceId: 1,
        name: "Search",
        description: "Search backend, traces exported to OpenTelemetry",
        periodicity: "10m",
        url: "https://www.google.com",
        method: "GET",
        regions: "gru",
        public: true,
        otelEndpoint: "https://otel.com:4337",
        otelHeaders: '[{"key":"Authorization","value":"Basic"}]',
      },
      {
        id: 5,
        active: true,
        createdAt: monitorsCreatedAt,
        workspaceId: 3,
        name: "Edge Proxy",
        description: "Checked from a private location",
        periodicity: "10m",
        url: "https://openstat.us",
        method: "GET",
        regions: "ams",
        public: true,
      },
      // Paused: API_TOKEN is fake, so every live check would fail.
      {
        id: 6,
        active: false,
        createdAt: monitorsCreatedAt,
        workspaceId: 1,
        name: "Orders API",
        description: "Authenticated with workspace variables",
        periodicity: "10m",
        url: "{{API_BASE_URL}}/api/v1/orders",
        method: "POST",
        regions: "ams",
        headers:
          '[{"key":"Authorization","value":"Bearer {{API_TOKEN}}"},{"key":"Content-Type","value":"application/json"}]',
        body: '{"tenant":"{{TENANT_ID}}"}',
      },
    ])
    .onConflictDoNothing()
    .run();

  await db
    .insert(page)
    .values({
      id: 1,
      workspaceId: 1,
      title: "Acme Inc.",
      description: "Live status of the Acme API, website and search.",
      icon: "https://www.openstatus.dev/favicon.ico",
      slug: "status",
      customDomain: "",
      published: true,
    })
    .onConflictDoNothing()
    .run();

  await db
    .insert(page)
    .values({
      id: 2,
      workspaceId: 1,
      title: "Acme Enterprise",
      description: "Status of the dedicated Enterprise infrastructure.",
      icon: "https://www.openstatus.dev/favicon.ico",
      slug: "acme",
      customDomain: "status.acme.com",
      published: true,
      configuration: {
        value: "runs",
        type: "absolute",
        uptime: true,
        theme: "default",
      },
    })
    .onConflictDoNothing()
    .run();

  await db
    .insert(user)
    .values({
      id: 1,
      tenantId: "1",
      firstName: "Speed",
      lastName: "Matters",
      email: "ping@openstatus.dev",
      photoUrl: "",
    })
    .onConflictDoNothing()
    .run();
  await db
    .insert(usersToWorkspaces)
    .values({ workspaceId: 1, userId: 1 })
    .onConflictDoNothing()
    .run();

  // Fixed tokens so the dashboard and scripts/screenshot.mjs log in without a
  // magic link; main() refuses non-local databases.
  await db
    .insert(user)
    .values([
      {
        id: 2,
        tenantId: "2",
        name: "Maximilian Kaske",
        firstName: "Maximilian",
        lastName: "Kaske",
        email: "max@openstatus.dev",
        emailVerified: new Date(),
        photoUrl: "https://github.com/mxkaske.png",
      },
      {
        id: 3,
        tenantId: "3",
        name: "Thibault Le Ouay Ducasse",
        firstName: "Thibault",
        lastName: "Le Ouay Ducasse",
        email: "thibault@openstatus.dev",
        emailVerified: new Date(),
        photoUrl: "https://github.com/thibaultleouay.png",
      },
    ])
    .onConflictDoNothing()
    .run();
  await db
    .insert(usersToWorkspaces)
    .values([
      { workspaceId: 1, userId: 2, role: "owner" },
      { workspaceId: 1, userId: 3, role: "admin" },
      { workspaceId: 2, userId: 2, role: "owner" },
      { workspaceId: 3, userId: 3, role: "owner" },
    ])
    .onConflictDoNothing()
    .run();
  const farFuture = new Date("2099-01-01T00:00:00Z");
  await db
    .insert(session)
    .values([
      { sessionToken: "seed-session-max", userId: 2, expires: farFuture },
      { sessionToken: "seed-session-thibault", userId: 3, expires: farFuture },
    ])
    .onConflictDoNothing()
    .run();

  await db
    .insert(environmentVariable)
    .values([
      {
        workspaceId: 1,
        key: "API_BASE_URL",
        value: "https://www.openstatus.dev",
        createdBy: 2,
        updatedBy: 2,
      },
      {
        workspaceId: 1,
        key: "API_TOKEN",
        value: "sk_test_seed_token",
        createdBy: 2,
        updatedBy: 3,
      },
      {
        workspaceId: 1,
        key: "TENANT_ID",
        value: "acme",
        createdBy: 3,
        updatedBy: 3,
      },
      {
        workspaceId: 1,
        key: "STAGING_BASE_URL",
        value: "https://staging.acme.com",
        createdBy: 3,
        updatedBy: 3,
      },
    ])
    .onConflictDoNothing()
    .run();

  // Page Components - representing monitors on the status page
  await db
    .insert(pageComponent)
    .values([
      {
        id: 1,
        workspaceId: 1,
        pageId: 1,
        type: "monitor",
        monitorId: 1,
        name: "API",
        description: "Public REST API",
        order: 0,
      },
      {
        id: 2,
        workspaceId: 1,
        pageId: 1,
        type: "monitor",
        monitorId: 2,
        name: "Legacy Dashboard",
        description: "Being retired, read-only",
        order: 1,
      },
    ])
    .onConflictDoNothing()
    .run();

  await db
    .insert(notification)
    .values({
      id: 1,
      provider: "email",
      name: "On-call email",
      data: '{"email":"ping@openstatus.dev"}',
      workspaceId: 1,
    })
    .onConflictDoNothing()
    .run();

  await db
    .insert(notificationsToMonitors)
    .values({ monitorId: 1, notificationId: 1 })
    .onConflictDoNothing()
    .run();

  // Status Report 1 - Resolved incident from 7 days ago
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const sevenDaysAgoPlus30Min = new Date(
    sevenDaysAgo.getTime() + 30 * 60 * 1000,
  );
  const sevenDaysAgoPlus90Min = new Date(
    sevenDaysAgo.getTime() + 90 * 60 * 1000,
  );
  const sevenDaysAgoPlus120Min = new Date(
    sevenDaysAgo.getTime() + 120 * 60 * 1000,
  );

  await db
    .insert(statusReport)
    .values({
      id: 1,
      workspaceId: 1,
      pageId: 1,
      title: "API Gateway Degraded Performance",
      status: "resolved",
      updatedAt: sevenDaysAgoPlus120Min,
    })
    .onConflictDoNothing()
    .run();

  await db
    .insert(statusReportUpdate)
    .values([
      {
        id: 1,
        statusReportId: 1,
        status: "investigating",
        message:
          "We are investigating reports of slow API response times affecting some customers.",
        date: sevenDaysAgo,
      },
      {
        id: 2,
        statusReportId: 1,
        status: "identified",
        message:
          "We have identified the issue as a database connection pool exhaustion and are working on a fix.",
        date: sevenDaysAgoPlus30Min,
      },
      {
        id: 3,
        statusReportId: 1,
        status: "monitoring",
        message:
          "A fix has been deployed and we are monitoring the system. Response times are returning to normal.",
        date: sevenDaysAgoPlus90Min,
      },
      {
        id: 4,
        statusReportId: 1,
        status: "resolved",
        message:
          "All systems are operating normally. The issue has been fully resolved.",
        date: sevenDaysAgoPlus120Min,
      },
    ])
    .onConflictDoNothing()
    .run();

  // Status Report 2 - Ongoing incident from 2 hours ago
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
  const oneHourAgo = new Date(Date.now() - 1 * 60 * 60 * 1000);
  const twentyMinutesAgo = new Date(Date.now() - 20 * 60 * 1000);

  await db
    .insert(statusReport)
    .values({
      id: 2,
      workspaceId: 1,
      pageId: 1,
      title: "Increased Error Rates on Monitoring Checks",
      status: "resolved",
      updatedAt: oneHourAgo,
    })
    .onConflictDoNothing()
    .run();

  await db
    .insert(statusReportUpdate)
    .values([
      {
        id: 5,
        statusReportId: 2,
        status: "investigating",
        message:
          "We are seeing elevated error rates on some monitoring checks and are investigating the root cause.",
        date: twoHoursAgo,
      },
      {
        id: 6,
        statusReportId: 2,
        status: "monitoring",
        message:
          "We have applied a fix and are monitoring the situation. Error rates are decreasing.",
        date: oneHourAgo,
      },
      {
        id: 7,
        statusReportId: 2,
        status: "resolved",
        message:
          "Everything is under control, we continue to monitor the situation.",
        date: twentyMinutesAgo,
      },
    ])
    .onConflictDoNothing()
    .run();

  // Maintenance windows spread across 30 days
  const twentyDaysAgo = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000);
  const twentyDaysAgoPlus2Hours = new Date(
    twentyDaysAgo.getTime() + 2 * 60 * 60 * 1000,
  );

  const fiveDaysFromNow = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
  const fiveDaysFromNowPlus4Hours = new Date(
    fiveDaysFromNow.getTime() + 4 * 60 * 60 * 1000,
  );

  await db
    .insert(maintenance)
    .values([
      {
        id: 1,
        workspaceId: 1,
        title: "Database Migration and Optimization",
        message:
          "We will be performing database maintenance to improve performance. Some queries may be slower during this window.",
        from: twentyDaysAgo,
        to: twentyDaysAgoPlus2Hours,
        pageId: 1,
      },
      {
        id: 2,
        workspaceId: 1,
        title: "Infrastructure Upgrade",
        message:
          "We will be upgrading our monitoring infrastructure to the latest version. Expect brief interruptions in data collection.",
        from: fiveDaysFromNow,
        to: fiveDaysFromNowPlus4Hours,
        pageId: 1,
      },
    ])
    .onConflictDoNothing()
    .run();

  // the first update is the announcement; later ones are the timeline
  await db
    .insert(maintenanceUpdate)
    .values([
      {
        id: 1,
        maintenanceId: 1,
        message:
          "We will be performing database maintenance to improve performance. Some queries may be slower during this window.",
        date: twentyDaysAgo,
      },
      {
        id: 2,
        maintenanceId: 1,
        message: "Maintenance completed. All queries are back to full speed.",
        date: twentyDaysAgoPlus2Hours,
      },
      {
        id: 3,
        maintenanceId: 2,
        message:
          "We will be upgrading our monitoring infrastructure to the latest version. Expect brief interruptions in data collection.",
        date: new Date(),
      },
    ])
    .onConflictDoNothing()
    .run();

  // Link status reports to page components
  await db
    .insert(statusReportsToPageComponents)
    .values([
      {
        statusReportId: 1,
        pageComponentId: 1,
      },
      {
        statusReportId: 2,
        pageComponentId: 1,
      },
    ])
    .onConflictDoNothing()
    .run();

  // Link maintenances to page components
  await db
    .insert(maintenancesToPageComponents)
    .values([
      {
        maintenanceId: 1,
        pageComponentId: 1,
      },
    ])
    .onConflictDoNothing()
    .run();

  // Incidents - realistic past incidents that were resolved
  const fifteenDaysAgo = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);
  const fifteenDaysAgoPlus2Hours = new Date(
    fifteenDaysAgo.getTime() + 2 * 60 * 60 * 1000,
  );

  const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
  const threeDaysAgoPlus20Min = new Date(
    threeDaysAgo.getTime() + 20 * 60 * 1000,
  );

  await db
    .insert(monitorIncidentTable)
    .values([
      {
        id: 1,
        workspaceId: 1,
        monitorId: 1,
        createdAt: fifteenDaysAgo,
        startedAt: fifteenDaysAgo,
        acknowledgedAt: new Date(fifteenDaysAgo.getTime() + 5 * 60 * 1000),
        resolvedAt: fifteenDaysAgoPlus2Hours,
      },
      {
        id: 2,
        workspaceId: 1,
        monitorId: 1,
        createdAt: threeDaysAgo,
        startedAt: threeDaysAgo,
        acknowledgedAt: new Date(threeDaysAgo.getTime() + 2 * 60 * 1000),
        resolvedAt: threeDaysAgoPlus20Min,
      },
      {
        id: 3,
        workspaceId: 1,
        monitorId: 3,
        createdAt: tenDaysAgo,
        startedAt: tenDaysAgo,
        resolvedAt: new Date(tenDaysAgo.getTime() + 45 * 60 * 1000),
        resolvedBy: 2,
        excusedAt: new Date(tenDaysAgo.getTime() + 2 * 60 * 60 * 1000),
        excusedBy: 2,
        excusedReason: "Planned DNS cutover, the failing checks were expected.",
      },
      ...monitorIncidentsSeed(),
    ])
    .onConflictDoNothing()
    .run();

  await db
    .insert(incident)
    .values({
      id: 1,
      workspaceId: 1,
      title: "Elevated API error rates",
      severity: "major",
      status: "mitigated",
      summary: "Increased 5xx responses on the public API.",
      commanderId: 2,
      declaredBy: 3,
      declaredAt: twoHoursAgo,
      startedAt: new Date(twoHoursAgo.getTime() - 10 * 60 * 1000),
      mitigatedAt: new Date(twoHoursAgo.getTime() + 45 * 60 * 1000),
      statusReportId: 2,
    })
    .onConflictDoNothing()
    .run();
  // Messages follow the service formats so the timeline parses them into
  // sentences; one row of every kind the incident page renders.
  const minutesAfterDeclare = (m: number) =>
    new Date(twoHoursAgo.getTime() + m * 60 * 1000);
  await db
    .insert(incidentEvent)
    .values([
      {
        incidentId: 1,
        type: "declared",
        message: "Declared as major: Elevated API error rates",
        createdBy: 3,
        createdAt: twoHoursAgo,
      },
      {
        incidentId: 1,
        type: "slack_channel_bound",
        message: "Slack channel <#C0C7Y4CG6F2> bound",
        createdBy: null,
        createdAt: minutesAfterDeclare(1),
      },
      {
        incidentId: 1,
        type: "status_report_linked",
        message: "Linked status report #2",
        createdBy: 3,
        createdAt: minutesAfterDeclare(2),
      },
      {
        incidentId: 1,
        type: "note",
        message:
          "Rolling back the latest API deploy, 5xx started right after it went out.",
        source: "slack",
        sourceRef:
          "https://openstatus.slack.com/archives/C0C7Y4CG6F2/p1700000000000100",
        createdBy: 2,
        createdAt: minutesAfterDeclare(12),
      },
      {
        incidentId: 1,
        type: "commander_changed",
        message: "Commander set to Maximilian Kaske",
        source: "slack",
        createdBy: 3,
        createdAt: minutesAfterDeclare(15),
      },
      // Written before `source` existed: the Slack link lives in the message
      // until `scripts/backfill-incident-event-source.mts` moves it.
      {
        incidentId: 1,
        type: "note",
        message:
          "Rollback is out in all regions, watching the error rate.\n\n[From Slack](https://openstatus.slack.com/archives/C0C7Y4CG6F2/p1700000000000200)",
        createdBy: 3,
        createdAt: minutesAfterDeclare(20),
      },
      {
        incidentId: 1,
        type: "status_changed",
        message:
          "Status changed from open to mitigated\n\nRollback done, error rate back to baseline.",
        createdBy: 2,
        createdAt: minutesAfterDeclare(45),
      },
      {
        incidentId: 1,
        type: "note",
        message:
          "Baseline for 30 minutes now. Keeping the incident open until p99 latency recovers too.",
        createdBy: 2,
        createdAt: minutesAfterDeclare(75),
      },
      // Unbound again so the timeline and the incident's (empty) Slack binding agree.
      {
        incidentId: 1,
        type: "slack_channel_unbound",
        message: "Slack channel <#C0C7Y4CG6F2> unbound",
        createdBy: null,
        createdAt: minutesAfterDeclare(80),
      },
    ])
    .run();

  // Resolved and acknowledged, so response times and averages have data.
  const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
  const afterDeclare = (m: number) =>
    new Date(fiveDaysAgo.getTime() + m * 60 * 1000);
  await db
    .insert(incident)
    .values({
      id: 2,
      workspaceId: 1,
      title: "Search results delayed",
      severity: "minor",
      status: "resolved",
      summary: "Search index lagged behind by up to 20 minutes.",
      commanderId: 3,
      declaredBy: 2,
      declaredAt: fiveDaysAgo,
      startedAt: afterDeclare(-15),
      acknowledgedAt: afterDeclare(4),
      acknowledgedBy: 3,
      mitigatedAt: afterDeclare(35),
      resolvedAt: afterDeclare(90),
      resolvedBy: 3,
    })
    .onConflictDoNothing()
    .run();
  await db
    .insert(incidentEvent)
    .values([
      {
        incidentId: 2,
        type: "declared",
        message: "Declared as minor: Search results delayed",
        createdBy: 2,
        createdAt: fiveDaysAgo,
      },
      {
        incidentId: 2,
        type: "acknowledged",
        message: "Incident acknowledged",
        createdBy: 3,
        createdAt: afterDeclare(4),
      },
      {
        incidentId: 2,
        type: "status_changed",
        message: "Status changed from open to mitigated",
        createdBy: 3,
        createdAt: afterDeclare(35),
      },
      {
        incidentId: 2,
        type: "status_changed",
        message: "Status changed from mitigated to resolved",
        createdBy: 3,
        createdAt: afterDeclare(90),
      },
    ])
    .run();

  // One window per state: running (continue), scheduled (pause), ended.
  const hour = 60 * 60 * 1000;
  const now = Date.now();
  await db
    .insert(monitorMaintenanceWindow)
    .values([
      {
        id: 1,
        workspaceId: 1,
        title: "Search reindex",
        mode: "continue",
        from: new Date(now - hour),
        to: new Date(now + 2 * hour),
        createdBy: 2,
      },
      {
        id: 2,
        workspaceId: 1,
        title: "Website hosting migration",
        mode: "pause",
        from: new Date(now + 2 * 24 * hour),
        to: new Date(now + 2 * 24 * hour + hour),
        createdBy: 3,
      },
      {
        id: 3,
        workspaceId: 1,
        title: "API load balancer upgrade",
        mode: "continue",
        from: new Date(now - 6 * 24 * hour),
        to: new Date(now - 6 * 24 * hour + 30 * 60 * 1000),
        createdBy: 2,
      },
    ])
    .onConflictDoNothing()
    .run();
  await db
    .insert(monitorMaintenanceWindowToMonitor)
    .values([
      { monitorMaintenanceWindowId: 1, monitorId: 4 },
      { monitorMaintenanceWindowId: 2, monitorId: 3 },
      { monitorMaintenanceWindowId: 3, monitorId: 1 },
    ])
    .onConflictDoNothing()
    .run();

  await db
    .insert(frozenMonitorUptime)
    .values(frozenUptimeSeed())
    .onConflictDoNothing()
    .run();

  await db
    .insert(privateLocation)
    .values({
      id: 1,
      name: "My Home",
      token: "my-secret-key",
      workspaceId: 3,
      createdAt: new Date(),
    })
    .onConflictDoNothing()
    .run();
  await db
    .insert(privateLocationToMonitors)
    .values({
      privateLocationId: 1,
      monitorId: 5,
      createdAt: new Date(),
    })
    .onConflictDoNothing()
    .run();

  await db
    .insert(externalService)
    .values(externalServicesSeed)
    .onConflictDoNothing()
    .run();

  await db
    .insert(escalationPath)
    .values(escalationPathsSeed())
    .onConflictDoNothing()
    .run();

  // after the paths and the notification channel its runs point at
  const onCall = onCallSeed();
  await db
    .insert(alertSource)
    .values(onCall.sources)
    .onConflictDoNothing()
    .run();
  await db.insert(alertEvent).values(onCall.events).onConflictDoNothing().run();
  await db.insert(alert).values(onCall.alerts).onConflictDoNothing().run();
  await db
    .insert(escalationRun)
    .values(onCall.runs)
    .onConflictDoNothing()
    .run();
  // no id of their own to conflict on: only on a database without them
  const seeded = await db.select().from(escalationRunEvent).limit(1).all();
  if (seeded.length === 0) {
    await db.insert(escalationRunEvent).values(onCall.runEvents).run();
  }

  const webhooks = webhooksSeed();
  await db.insert(webhookEndpoint).values(webhooks.endpoints).run();
  await db.insert(event).values(webhooks.events).run();
  await db.insert(webhookDelivery).values(webhooks.deliveries).run();

  process.exit(0);
}

main().catch((e) => {
  console.error("Seed failed");
  console.error(e);
  process.exit(1);
});
