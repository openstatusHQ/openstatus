import { describe, expect, it } from "vitest";

import { HELP_LINKS } from "@/config/help";
import { SETTINGS_TABS } from "@/config/settings";

import {
  createGroup,
  createMaintenanceItem,
  createMaintenanceWindowItem,
  createStatusReportItem,
  helpGroup,
  navigationGroup,
  settingsGroup,
  themeGroup,
} from "./static";

describe("navigationGroup", () => {
  it("follows the sidebar order", () => {
    expect(navigationGroup().items.map((i) => i.label)).toEqual([
      "Overview",
      "Assistant",
      "Monitors",
      "Maintenance windows",
      "Private locations",
      "Environment variables",
      "Incidents",
      "Notifications",
      "On-call",
      "Status pages",
      "Drafts",
      "Agents",
      "Slack agent",
      "MCP",
      "Playbooks",
      "Developers",
      "API keys",
      "Webhooks",
      "CLI",
    ]);
  });

  it("navigates to each item's href", () => {
    expect(navigationGroup().items.map((item) => item.action)).toEqual(
      [
        "/overview",
        "/chat",
        "/monitors",
        "/maintenance-windows",
        "/private-locations",
        "/environment-variables",
        "/incidents",
        "/notifications",
        "/on-call",
        "/status-pages",
        "/drafts",
        "/agents/slack",
        "/agents/slack",
        "/agents/mcp",
        "/agents/playbooks",
        "/developers/api-keys",
        "/developers/api-keys",
        "/developers/webhooks",
        "/developers/cli",
      ].map((href) => ({ type: "navigate", href })),
    );
  });

  it("finds API keys and the CLI by what people type", () => {
    const items = navigationGroup().items;
    const keywords = (label: string) =>
      items.find((i) => i.label === label)?.keywords ?? [];
    expect(keywords("API keys")).toEqual(
      expect.arrayContaining(["api key", "token", "terraform"]),
    );
    expect(keywords("CLI")).toContain("terminal");
  });

  it("keeps values unique", () => {
    const values = navigationGroup().items.map((i) => i.value);
    expect(new Set(values).size).toBe(values.length);
  });
});

describe("createStatusReportItem / createMaintenanceItem", () => {
  it("opens the sheet without a page at the root", () => {
    expect(createStatusReportItem().action).toEqual({
      type: "sheet",
      sheet: { sheet: "status-report", pageId: undefined },
    });
    expect(createMaintenanceItem().action).toEqual({
      type: "sheet",
      sheet: { sheet: "maintenance", pageId: undefined },
    });
  });

  it("passes the page id through when scoped", () => {
    expect(createStatusReportItem(7).action).toEqual({
      type: "sheet",
      sheet: { sheet: "status-report", pageId: 7 },
    });
    expect(createMaintenanceItem(7).action).toEqual({
      type: "sheet",
      sheet: { sheet: "maintenance", pageId: 7 },
    });
  });

  it("uses a distinct value when scoped so it never collides with the root item", () => {
    expect(createStatusReportItem().value).toBe("Create status report");
    expect(createStatusReportItem(7).value).toBe("create-status-report");
    expect(createMaintenanceItem().value).toBe("Create maintenance");
    expect(createMaintenanceItem(7).value).toBe("create-maintenance");
  });
});

describe("createMaintenanceWindowItem", () => {
  it("preselects the monitor only when scoped", () => {
    expect(createMaintenanceWindowItem().action).toEqual({
      type: "sheet",
      sheet: { sheet: "maintenance-window", monitorId: undefined },
    });
    expect(createMaintenanceWindowItem(3).action).toEqual({
      type: "sheet",
      sheet: { sheet: "maintenance-window", monitorId: 3 },
    });
  });

  it("is the only create command found by window", () => {
    const found = createGroup().items.filter((i) =>
      [i.label, ...(i.keywords ?? [])].some((t) => t.includes("window")),
    );
    expect(found.map((i) => i.label)).toEqual(["Create maintenance window"]);
  });
});

describe("createGroup", () => {
  it("leads with Create incident", () => {
    const [first] = createGroup().items;
    expect(first.label).toBe("Create incident");
    expect(first.action).toEqual({
      type: "sheet",
      sheet: { sheet: "declare-incident" },
    });
  });

  it("keeps values unique, also against the navigation", () => {
    const values = [
      ...createGroup(["alerts"]).items,
      ...navigationGroup().items,
    ].map((i) => i.value);
    expect(new Set(values).size).toBe(values.length);
  });

  it("opens the alert source sheet only for a workspace with the feature", () => {
    const sheets = (features?: ["alerts"]) =>
      createGroup(features).items.flatMap((i) =>
        i.action.type === "sheet" ? [i.action.sheet.sheet] : [],
      );
    expect(sheets()).not.toContain("alert-source");
    expect(sheets(["alerts"])).toContain("alert-source");
  });

  it("routes what is created on a page to that page", () => {
    const hrefs = createGroup().items.flatMap((i) =>
      i.action.type === "navigate" ? [i.action.href] : [],
    );
    expect(hrefs).toEqual([
      "/monitors/create",
      "/status-pages/create",
      "/notifications#notifier-channels",
      "/settings/general#team-members",
    ]);
  });
});

describe("settingsGroup", () => {
  it("starts with every settings tab", () => {
    const items = settingsGroup().items;
    expect(items.slice(0, SETTINGS_TABS.length).map((i) => i.label)).toEqual(
      SETTINGS_TABS.map((t) => t.label),
    );
  });

  it("deep-links to settings anchors", () => {
    const members = settingsGroup().items.find(
      (i) => i.label === "Team members",
    );
    expect(members?.action).toEqual({
      type: "navigate",
      href: "/settings/general#team-members",
    });
  });

  it("finds every item by typing settings", () => {
    for (const item of settingsGroup().items) {
      expect(item.keywords).toContain("settings");
    }
  });

  it("keeps values unique", () => {
    const values = settingsGroup().items.map((i) => i.value);
    expect(new Set(values).size).toBe(values.length);
  });
});

describe("helpGroup", () => {
  it("opens the support sheet first", () => {
    const [support] = helpGroup(() => {}).items;
    expect(support.action).toEqual({
      type: "sheet",
      sheet: { sheet: "support" },
    });
  });

  it("copies the agent prompt second", () => {
    let calls = 0;
    const [, ask] = helpGroup(() => calls++).items;
    if (ask.action.type === "run") ask.action.run();
    expect(calls).toBe(1);
  });

  it("opens help links externally", () => {
    const links = helpGroup(() => {}).items.slice(2);
    expect(links.map((i) => i.action)).toEqual(
      HELP_LINKS.map((l) => ({ type: "external", href: l.href })),
    );
  });
});

describe("themeGroup", () => {
  function toggle(resolvedTheme: string | undefined) {
    const calls: string[] = [];
    const [item] = themeGroup(resolvedTheme, (t) => calls.push(t)).items;
    if (item.action.type === "run") item.action.run();
    return { label: item.label, calls };
  }

  it("switches dark to light", () => {
    expect(toggle("dark")).toEqual({
      label: "Switch to light theme",
      calls: ["light"],
    });
  });

  it("switches light or unknown to dark", () => {
    expect(toggle("light").calls).toEqual(["dark"]);
    expect(toggle(undefined)).toEqual({
      label: "Switch to dark theme",
      calls: ["dark"],
    });
  });
});
