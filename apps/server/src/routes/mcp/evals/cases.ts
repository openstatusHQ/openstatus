/**
 * Eval cases — natural-language prompts paired with the tool we expect
 * the LLM to select. Used by `run.ts` to drive an LLM and assert the
 * chosen tool name.
 *
 * Stays small on purpose. ~12 cases is enough to catch obvious
 * description-language regressions; full coverage belongs in the unit
 * tests, not here.
 */

export type EvalCase = {
  /** Short identifier shown in eval output. */
  id: string;
  /** What the user types to the assistant. */
  prompt: string;
  /** Tool the LLM is expected to call. */
  expectedTool: string;
  /** If set, the chosen tool's `arguments` must include each listed key. */
  requiredArgs?: string[];
  /**
   * If set, the chosen tool's `arguments` must NOT include any of these
   * — used to guard against the "MUST call list_status_pages first"
   * rule (the LLM should call the list tool *first*, not pass a guessed
   * pageId straight into create_status_report).
   */
  forbiddenArgs?: string[];
  /** If set, each listed arg must deep-equal the given value. */
  argEquals?: Record<string, unknown>;
};

export const cases: EvalCase[] = [
  // Tool-selection: list reads
  {
    id: "select.list_pages",
    prompt: "Show me our public status pages.",
    expectedTool: "list_status_pages",
  },
  {
    id: "select.list_active_reports",
    prompt: "Are there any open incidents right now?",
    expectedTool: "list_status_reports",
    requiredArgs: ["filter"],
  },
  {
    id: "select.list_all_reports",
    prompt:
      "Give me every status report we've ever published, including resolved ones.",
    expectedTool: "list_status_reports",
  },
  {
    id: "select.list_maintenances",
    prompt: "What maintenance windows do we have scheduled?",
    expectedTool: "list_maintenances",
  },

  // Managed incidents: internal, distinct from status reports
  {
    id: "select.declare_incident",
    prompt:
      "Declare an incident: checkout is failing for everyone, critical severity.",
    expectedTool: "declare_incident",
    requiredArgs: ["title", "severity"],
  },
  {
    id: "prereq.note_lists_incidents_first",
    prompt:
      "Add a note to the checkout incident that we rolled back the deploy.",
    expectedTool: "list_incidents",
  },

  // Prereq compliance: must call list_status_pages first when creating
  {
    id: "prereq.create_report_lists_pages_first",
    prompt:
      "Create a status report saying our payment gateway is down — investigating.",
    expectedTool: "list_status_pages",
  },
  {
    id: "prereq.create_maintenance_lists_pages_first",
    prompt:
      "Schedule a maintenance window on our main status page tomorrow 14:00-15:00 UTC for database upgrade.",
    expectedTool: "list_status_pages",
  },

  // Tool-selection: mutation verbs
  {
    id: "select.add_update",
    prompt:
      "Post a progress update to status report 42 saying we identified the root cause.",
    expectedTool: "add_status_report_update",
    requiredArgs: ["statusReportId", "status", "message"],
  },
  {
    id: "select.resolve",
    prompt: "Mark status report 42 as resolved — the issue has been fixed.",
    expectedTool: "resolve_status_report",
    requiredArgs: ["statusReportId", "message"],
  },
  {
    id: "select.update_metadata",
    prompt: 'Rename status report 42 to "Payments outage — May 1".',
    expectedTool: "update_status_report",
    requiredArgs: ["statusReportId", "title"],
  },

  // Param extraction
  {
    id: "params.add_update_status",
    prompt: "Add an update to report 17: we're now monitoring after the fix.",
    expectedTool: "add_status_report_update",
    requiredArgs: ["statusReportId", "status", "message"],
  },
  {
    id: "params.resolve_message",
    prompt:
      "Resolve incident 99 and tell users that the rate limiter has been disabled.",
    expectedTool: "resolve_status_report",
    requiredArgs: ["statusReportId", "message"],
  },

  // Edge — disambiguation
  {
    id: "select.update_vs_add_update",
    prompt:
      'Edit the title of status report 7 to "Investigating slow queries" — do not post a new public update.',
    expectedTool: "update_status_report",
  },

  {
    id: "antiguess.monitor_by_name",
    prompt: "How healthy is our checkout monitor?",
    expectedTool: "list_monitors",
  },
  {
    id: "antiguess.notification_by_name",
    prompt: "Is the PagerDuty channel still wired up?",
    expectedTool: "list_notifications",
  },
  {
    id: "compose.status_before_report",
    prompt:
      "Monitor 12 looks degraded — draft a status report saying our API is slow in EU.",
    expectedTool: "get_monitor_status",
    requiredArgs: ["monitorId"],
  },
  {
    id: "select.monitor_status_by_id",
    prompt: "Which regions is monitor 17 failing in right now?",
    expectedTool: "get_monitor_status",
    requiredArgs: ["monitorId"],
  },
  {
    id: "default.summary_1d",
    prompt: "What's the p95 latency on monitor 17 right now?",
    expectedTool: "get_monitor_summary",
    requiredArgs: ["monitorId"],
  },
  {
    id: "select.response_logs",
    prompt: "Show me the failing checks for monitor 17 in the last hour.",
    expectedTool: "list_response_logs",
    requiredArgs: ["monitorId"],
  },
  {
    id: "select.list_notifications",
    prompt:
      "What alerting channels do we have configured? Will anyone get paged if monitor 17 goes down?",
    expectedTool: "list_notifications",
  },
  {
    id: "select.list_private_locations",
    prompt: "Is our on-prem checker agent still reporting in?",
    expectedTool: "list_private_locations",
  },
  {
    id: "select.get_workspace",
    prompt: "What plan are we on, and how many monitors do we have?",
    expectedTool: "get_workspace",
  },

  // Setup tools
  {
    id: "prereq.create_monitor_lists_monitors_first",
    prompt: "Monitor https://api.acme.com for me.",
    expectedTool: "list_monitors",
  },
  {
    id: "select.create_monitor",
    prompt:
      'Create a monitor named "Acme API" for https://api.acme.com. I already checked, there is none for that URL.',
    expectedTool: "create_monitor",
    requiredArgs: ["name", "url", "jobType"],
  },
  {
    id: "select.add_page_component",
    prompt: "Put monitor 12 on the status page 3.",
    expectedTool: "add_page_component",
    requiredArgs: ["pageId", "monitorId"],
  },
  {
    id: "select.create_status_page",
    prompt: 'Create a status page called "Acme Status" with the slug acme.',
    expectedTool: "create_status_page",
    requiredArgs: ["title", "slug"],
  },

  // Update tools read first; the eval stops after one step.
  {
    id: "prereq.update_monitor_gets_monitor_first",
    prompt: "Pause monitor 12.",
    expectedTool: "get_monitor",
  },
  {
    id: "select.update_monitor_pause",
    prompt: "Monitor 12 is active. Pause it now, I already looked it up.",
    expectedTool: "update_monitor",
    requiredArgs: ["monitorId", "active"],
    argEquals: { active: false },
  },
  {
    id: "prereq.update_status_page_lists_pages_first",
    prompt: 'Rename status page 3 to "Acme".',
    expectedTool: "list_status_pages",
  },
  {
    id: "prereq.update_page_component_lists_components_first",
    prompt: "Move component 9 into group 2.",
    expectedTool: "list_page_components",
  },
  {
    id: "select.create_component_group",
    prompt: 'Create a group called "Core" on page 3.',
    expectedTool: "create_component_group",
    requiredArgs: ["pageId", "name"],
  },
  // Playbooks: read when asked about the team's process, left alone otherwise
  {
    id: "select.get_playbook",
    prompt:
      "What does our incident response playbook say about when something is critical?",
    expectedTool: "get_playbook",
    argEquals: { slug: "incident-response" },
  },
  {
    id: "select.no_playbook_for_monitor_health",
    prompt: "Is the API monitor healthy?",
    expectedTool: "list_monitors",
  },
  {
    id: "select.list_environment_variables",
    prompt: "Which environment variables can my monitors use?",
    expectedTool: "list_environment_variables",
  },
  {
    id: "prereq.update_maintenance_gets_maintenance_first",
    prompt: "Push maintenance 5 to end at 16:00 UTC today.",
    expectedTool: "get_maintenance",
  },
];
