import type { RouterOutputs } from "@openstatus/api";
import {
  builtinPlaybookSlugs,
  isBuiltinPlaybookSlug,
  playbookDefaultDescription,
  playbookDefaultTitle,
} from "@openstatus/db/src/schema/playbooks/constants";

import type { CommandMenuGroup } from "@/components/command-menu/types";
import { formatDateTimeWithYear } from "@/lib/formatter";

type Monitor = RouterOutputs["monitor"]["list"][number];
type StatusPage = RouterOutputs["page"]["list"][number];
type StatusReport = RouterOutputs["statusReport"]["list"][number];
type Maintenance = RouterOutputs["maintenance"]["list"][number];
type Workspace = RouterOutputs["workspace"]["list"][number];
type Incident = RouterOutputs["incident"]["list"][number];
type Playbook = RouterOutputs["playbook"]["list"][number];

export function incidentsGroup(
  incidents: Incident[] | undefined,
): CommandMenuGroup | null {
  if (!incidents || incidents.length === 0) return null;
  return {
    heading: "Incidents",
    idleLimit: 5,
    items: incidents.map((i) => ({
      value: `incident-${i.id}`,
      label: i.title,
      description: `${i.status} · ${i.severity}`,
      keywords: [i.title, i.status, i.severity, i.commander?.name].filter(
        Boolean,
      ) as string[],
      action: {
        type: "push",
        page: { type: "incident", id: i.id, title: i.title },
      },
    })),
  };
}

export function monitorsGroup(
  monitors: Monitor[] | undefined,
): CommandMenuGroup | null {
  if (!monitors || monitors.length === 0) return null;
  return {
    heading: "Monitors",
    idleLimit: 5,
    items: monitors.map((m) => {
      const name = m.name || "Untitled monitor";
      return {
        value: `monitor-${m.id}`,
        label: name,
        description: m.url,
        keywords: [name, m.url],
        action: {
          type: "push",
          page: { type: "monitor", id: m.id, name },
        },
      };
    }),
  };
}

export function statusPagesGroup(
  statusPages: StatusPage[] | undefined,
): CommandMenuGroup | null {
  if (!statusPages || statusPages.length === 0) return null;
  return {
    heading: "Status pages",
    idleLimit: 5,
    items: statusPages.map((p) => ({
      value: `status-page-${p.id}`,
      label: p.title,
      description: p.slug,
      keywords: [p.title, p.slug, p.customDomain].filter(Boolean) as string[],
      action: {
        type: "push",
        page: { type: "status-page", id: p.id, title: p.title },
      },
    })),
  };
}

export function statusReportsGroup(
  sortedStatusReports: StatusReport[] | undefined,
): CommandMenuGroup | null {
  if (!sortedStatusReports || sortedStatusReports.length === 0) return null;
  return {
    heading: "Status reports",
    idleLimit: 5,
    items: sortedStatusReports.map((r) => ({
      value: `status-report-${r.id}`,
      label: r.title,
      description: `${r.status} · ${r.page.title}`,
      keywords: [r.title, r.status, r.page.title],
      action: {
        type: "navigate",
        href: `/status-pages/${r.pageId}/status-reports/${r.id}`,
      },
    })),
  };
}

export function maintenancesGroup(
  sortedMaintenances: Maintenance[] | undefined,
  pageTitleById: Map<number, string>,
): CommandMenuGroup | null {
  if (!sortedMaintenances || sortedMaintenances.length === 0) return null;
  return {
    heading: "Maintenances",
    idleLimit: 5,
    items: sortedMaintenances.map((m) => ({
      value: `maintenance-${m.id}`,
      label: m.title,
      description: formatDateTimeWithYear(m.from),
      keywords: [m.title, pageTitleById.get(m.pageId ?? -1) ?? ""].filter(
        Boolean,
      ),
      action: {
        type: "navigate",
        href: `/status-pages/${m.pageId}/maintenances/${m.id}`,
      },
    })),
  };
}

export function playbooksGroup(
  playbooks: Playbook[] | undefined,
): CommandMenuGroup | null {
  if (!playbooks) return null;
  const custom = playbooks.filter((p) => !isBuiltinPlaybookSlug(p.slug));
  // built-in slugs always have a page, written or not
  const slugs = [...builtinPlaybookSlugs, ...custom.map((p) => p.slug)];
  return {
    heading: "Playbooks",
    idleLimit: 5,
    items: slugs.map((slug) => {
      const playbook = playbooks.find((p) => p.slug === slug);
      const title = playbook?.title ?? playbookDefaultTitle(slug);
      return {
        value: `playbook-${slug}`,
        label: title,
        description: playbook ? slug : `${slug} · empty`,
        keywords: [
          title,
          slug,
          playbook?.description ?? playbookDefaultDescription(slug),
        ].filter(Boolean),
        action: { type: "navigate", href: `/agents/playbooks/${slug}` },
      };
    }),
  };
}

export function workspacesGroup(
  otherWorkspaces: Workspace[],
  switchWorkspace: (slug: string) => void,
): CommandMenuGroup | null {
  if (otherWorkspaces.length === 0) return null;
  return {
    heading: "Workspace",
    items: otherWorkspaces.map((w) => ({
      value: `workspace-${w.id}`,
      label: w.name || "Untitled workspace",
      description: w.slug,
      keywords: [w.name || "Untitled workspace", w.slug],
      action: { type: "run", run: () => switchWorkspace(w.slug) },
    })),
  };
}
