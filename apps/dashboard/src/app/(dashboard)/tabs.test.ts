import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SETTINGS_TABS } from "@/config/settings";

import { AGENT_TABS } from "./agents/constants";
import { DEVELOPER_TABS } from "./developers/constants";
import { MONITOR_TABS } from "./monitors/[id]/constants";
import { ON_CALL_TABS } from "./on-call/constants";
import { STATUS_PAGE_TABS } from "./status-pages/[id]/constants";

const isGroup = (name: string) => name.startsWith("(");

// a folder is a URL segment with a page when it holds a page.tsx, directly or
// in a route group like `(list)`
function hasPage(dir: string) {
  if (existsSync(join(dir, "page.tsx"))) return true;
  return readdirSync(dir, { withFileTypes: true }).some(
    (entry) =>
      entry.isDirectory() &&
      isGroup(entry.name) &&
      existsSync(join(dir, entry.name, "page.tsx")),
  );
}

// A route group adds no URL segment: its folders count as the route's own.
function segmentFolders(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      const path = join(dir, entry.name);
      if (isGroup(entry.name)) return segmentFolders(path);
      return hasPage(path) ? [entry.name] : [];
    });
}

function routeFolders(route: string) {
  return segmentFolders(join(import.meta.dirname, route)).toSorted();
}

// The tab bar, the breadcrumb and the command menu all read these lists, so a
// route folder that is not in its list is a page none of them links to.
const AREAS: {
  route: string;
  tabs: readonly { value: string }[];
  /** folders that are a page but on purpose not a tab, with the reason */
  except?: Record<string, string>;
}[] = [
  { route: "monitors/[id]", tabs: MONITOR_TABS },
  {
    route: "status-pages/[id]",
    tabs: STATUS_PAGE_TABS,
    except: { report: "redirects old links to the History tab" },
  },
  { route: "agents", tabs: AGENT_TABS },
  { route: "developers", tabs: DEVELOPER_TABS },
  { route: "on-call", tabs: ON_CALL_TABS },
  { route: "settings", tabs: SETTINGS_TABS },
];

describe("tab lists and route folders", () => {
  it.each(AREAS)("$route has a tab per page folder", (area) => {
    const except = Object.keys(area.except ?? {});
    expect(
      routeFolders(area.route).filter((name) => !except.includes(name)),
    ).toEqual(area.tabs.map((tab) => tab.value).toSorted());
  });

  it.each(AREAS)("$route excepts only folders that exist", (area) => {
    expect(routeFolders(area.route)).toEqual(
      expect.arrayContaining(Object.keys(area.except ?? {})),
    );
  });
});
