import { eq } from "@openstatus/db";
import { maintenance, page, statusReport } from "@openstatus/db/src/schema";
import {
  createMonitor,
  createPage,
  createPageComponent,
} from "@openstatus/db/src/test/factories";
import { beforeAll, describe, expect, test } from "vitest";

import {
  getPublicStatusPageIndexing,
  getPublicStatusPageProxyRow,
  getPublicStatusPageRow,
  getPublicStatusPageSitemap,
} from "..";
import {
  createWorkspaceFixture,
  withTestTransaction,
} from "../../../test/helpers";

let workspaceId: number;

beforeAll(async () => {
  workspaceId = (await createWorkspaceFixture("team")).workspace.id;
});

describe("getPublicStatusPageRow", () => {
  test("resolves by slug or custom domain, case-insensitively", async () => {
    await withTestTransaction(async (tx) => {
      const suffix = Math.random().toString(36).slice(2, 8);
      const p = await createPage(
        workspaceId,
        {
          slug: `row-${suffix}`,
          customDomain: `Status-${suffix}.example.com`,
          accessType: "password",
          password: "s3cret",
          allowIndex: false,
        },
        tx,
      );
      for (const slug of [`ROW-${suffix}`, `status-${suffix}.EXAMPLE.com`]) {
        const row = await getPublicStatusPageRow({ input: { slug }, db: tx });
        expect(row).toMatchObject({
          id: p.id,
          accessType: "password",
          allowIndex: false,
        });
        expect(Array.isArray(row?.authEmailDomains)).toBe(true);
      }
    });
  });

  test("an empty custom domain never matches, and an unknown host is null", async () => {
    await withTestTransaction(async (tx) => {
      await createPage(workspaceId, { customDomain: "" }, tx);
      expect(
        await getPublicStatusPageRow({ input: { slug: "" }, db: tx }),
      ).toBeNull();
      expect(
        await getPublicStatusPageRow({
          input: { slug: "no-such-page-x9" },
          db: tx,
        }),
      ).toBeNull();
    });
  });

  test("a row that no longer parses is null", async () => {
    await withTestTransaction(async (tx) => {
      const p = await createPage(workspaceId, {}, tx);
      await tx
        .update(page)
        // safe: bypasses the enum to simulate a legacy row
        .set({ accessType: "legacy" as never })
        .where(eq(page.id, p.id));
      expect(
        await getPublicStatusPageRow({ input: { slug: p.slug }, db: tx }),
      ).toBeNull();
    });
  });
});

describe("getPublicStatusPageIndexing", () => {
  test("returns only the routing and indexing fields", async () => {
    await withTestTransaction(async (tx) => {
      const p = await createPage(
        workspaceId,
        { accessType: "password", password: "s3cret", allowIndex: false },
        tx,
      );
      const row = await getPublicStatusPageIndexing({
        input: { slug: p.slug.toUpperCase() },
        db: tx,
      });
      expect(row).toEqual({
        slug: p.slug,
        customDomain: "",
        accessType: "password",
        allowIndex: false,
      });
      expect(
        await getPublicStatusPageIndexing({ input: { slug: "" }, db: tx }),
      ).toBeNull();
    });
  });
});

describe("getPublicStatusPageProxyRow", () => {
  test("resolves by slug or custom domain with normalized gate and locale fields", async () => {
    await withTestTransaction(async (tx) => {
      const suffix = Math.random().toString(36).slice(2, 8);
      const p = await createPage(
        workspaceId,
        {
          slug: `proxy-${suffix}`,
          customDomain: `Status-${suffix}.example.com`,
          accessType: "email-domain",
          password: "s3cret",
          authEmailDomains: "acme.com,example.org",
          allowedIpRanges: "10.0.0.0/8",
          defaultLocale: "fr",
          locales: ["en", "fr"],
        },
        tx,
      );

      for (const slug of [`PROXY-${suffix}`, `status-${suffix}.EXAMPLE.com`]) {
        const row = await getPublicStatusPageProxyRow({
          input: { slug },
          db: tx,
        });
        expect(row).toEqual({
          slug: p.slug,
          customDomain: `Status-${suffix}.example.com`,
          accessType: "email-domain",
          password: "s3cret",
          authEmailDomains: ["acme.com", "example.org"],
          allowedIpRanges: ["10.0.0.0/8"],
          defaultLocale: "fr",
          locales: ["en", "fr"],
        });
      }
    });
  });

  test("returns null for unknown slug or legacy row that fails schema parse", async () => {
    await withTestTransaction(async (tx) => {
      expect(
        await getPublicStatusPageProxyRow({
          input: { slug: "no-such-proxy-page" },
          db: tx,
        }),
      ).toBeNull();

      const p = await createPage(workspaceId, {}, tx);
      await tx
        .update(page)
        // safe: bypasses the enum to simulate a legacy row
        .set({ accessType: "legacy" as never })
        .where(eq(page.id, p.id));
      expect(
        await getPublicStatusPageProxyRow({ input: { slug: p.slug }, db: tx }),
      ).toBeNull();
    });
  });
});

describe("getPublicStatusPageSitemap", () => {
  test("returns null for gated or noindex pages", async () => {
    await withTestTransaction(async (tx) => {
      const gated = await createPage(
        workspaceId,
        { accessType: "password", password: "s3cret", allowIndex: true },
        tx,
      );
      const noindex = await createPage(
        workspaceId,
        { accessType: "public", allowIndex: false },
        tx,
      );

      expect(
        await getPublicStatusPageSitemap({
          input: { slug: gated.slug },
          db: tx,
        }),
      ).toBeNull();
      expect(
        await getPublicStatusPageSitemap({
          input: { slug: noindex.slug },
          db: tx,
        }),
      ).toBeNull();
    });
  });

  test("returns active monitor, report, and maintenance IDs for public indexable pages", async () => {
    await withTestTransaction(async (tx) => {
      const p = await createPage(
        workspaceId,
        { accessType: "public", allowIndex: true },
        tx,
      );
      const activeMonitor = await createMonitor(
        workspaceId,
        { active: true },
        tx,
      );
      const inactiveMonitor = await createMonitor(
        workspaceId,
        { active: false },
        tx,
      );
      const deletedMonitor = await createMonitor(
        workspaceId,
        { active: true, deletedAt: new Date() },
        tx,
      );

      await createPageComponent(
        workspaceId,
        p.id,
        { type: "monitor", monitorId: activeMonitor.id, order: 0 },
        tx,
      );
      await createPageComponent(
        workspaceId,
        p.id,
        { type: "monitor", monitorId: inactiveMonitor.id, order: 1 },
        tx,
      );
      await createPageComponent(
        workspaceId,
        p.id,
        { type: "monitor", monitorId: deletedMonitor.id, order: 2 },
        tx,
      );
      await createPageComponent(
        workspaceId,
        p.id,
        { type: "static", order: 3 },
        tx,
      );

      const report = await tx
        .insert(statusReport)
        .values({
          workspaceId,
          pageId: p.id,
          title: "Incident",
          status: "resolved",
        })
        .returning()
        .get();
      const maint = await tx
        .insert(maintenance)
        .values({
          workspaceId,
          pageId: p.id,
          title: "Maint",
          message: "",
          from: new Date(),
          to: new Date(),
        })
        .returning()
        .get();

      const sitemap = await getPublicStatusPageSitemap({
        input: { slug: p.slug },
        db: tx,
      });

      expect(sitemap).toMatchObject({
        slug: p.slug,
        customDomain: null,
        monitorIds: [activeMonitor.id],
        reportIds: [report.id],
        maintenanceIds: [maint.id],
      });
    });
  });
});
