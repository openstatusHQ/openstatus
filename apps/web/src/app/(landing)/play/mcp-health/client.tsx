"use client";

import { Grid, GridItem } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@openstatus/ui/components/ui/dialog";
import { Tabs } from "@openstatus/ui/components/ui/tabs";
import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";
import {
  Fragment,
  createContext,
  useContext,
  useEffect,
  useState,
  useTransition,
} from "react";

import { Code, CodeBlock } from "@/components/common/code";
import { Anchor } from "@/components/common/link";
import {
  ToolDialogBody,
  ToolDialogContent,
  ToolTabsContent,
  ToolTabsList,
  ToolTabsTrigger,
} from "@/components/content/tool/dialog";
import {
  ToolButton,
  ToolButtonLink,
  ToolForm,
  type ToolHeader,
  ToolHeadersEditor,
  ToolInput,
  ToolTextButton,
} from "@/components/content/tool/form";
import {
  ToolCallout,
  ToolDisclosure,
  ToolDisclosureSummary,
  ToolList,
  ToolNote,
} from "@/components/content/tool/page";
import {
  ToolLegendChip,
  ToolStatusSquare,
} from "@/components/content/tool/status";
import {
  ToolTable,
  ToolTableBody,
  ToolTableCaption,
  ToolTableCell,
  ToolTableHead,
  ToolTableHeader,
  ToolTableRow,
} from "@/components/content/tool/table";

import type {
  HealthCheckReport,
  StepResult,
  ToolInfo,
} from "../../../../lib/mcp/health-check";
import { toast } from "../../../../lib/toast";
import { searchParamsParsers } from "./search-params";
import {
  STEP_REQUEST_BODIES,
  type StepKey,
  VERDICT_LABEL,
  VERDICT_TONE,
  formatResponseBody,
  originOf,
  statusDotTone,
} from "./utils";

const SAMPLE_URLS = ["https://hf.co/mcp", "https://mcp.context7.com/mcp"];

type ApiResponse =
  | { id: string; report: HealthCheckReport }
  | { error: string; code: string; details?: unknown };

type McpHealthContextType = {
  report: HealthCheckReport | null;
  setReport: React.Dispatch<React.SetStateAction<HealthCheckReport | null>>;
  id: string | null;
  setId: (next: string | null) => void;
};

const McpHealthContext = createContext<McpHealthContextType | null>(null);

export function McpHealthProvider({
  children,
  defaultReport = null,
}: {
  children: React.ReactNode;
  defaultReport?: HealthCheckReport | null;
}) {
  const [report, setReport] = useState<HealthCheckReport | null>(defaultReport);
  const [{ id: urlId }, setSearchParams] = useQueryStates(searchParamsParsers);
  const [id, setLocalId] = useState<string | null>(urlId);

  useEffect(() => {
    setLocalId(urlId);
  }, [urlId]);

  const setId: McpHealthContextType["setId"] = (next) => {
    setLocalId(next);
    void setSearchParams({ id: next });
  };

  return (
    <McpHealthContext.Provider value={{ report, setReport, id, setId }}>
      {children}
    </McpHealthContext.Provider>
  );
}

function useMcpHealthContext() {
  const context = useContext(McpHealthContext);
  if (!context) {
    throw new Error(
      "useMcpHealthContext must be used within a McpHealthProvider",
    );
  }
  return context;
}

export function Form({ defaultUrl = "" }: { defaultUrl?: string }) {
  const { setReport, setId } = useMcpHealthContext();
  const [headers, setHeaders] = useState<ToolHeader[]>([]);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.target as HTMLFormElement);
    const url = String(formData.get("url") ?? "").trim();
    if (!url) {
      toast.error("Enter an MCP server URL");
      return;
    }
    try {
      new URL(url);
    } catch {
      toast.error("Invalid URL");
      return;
    }

    setReport(null);
    setId(null);

    startTransition(async () => {
      const toastId = toast.loading("Running MCP handshake...", {
        duration: Number.POSITIVE_INFINITY,
        closeButton: false,
      });
      try {
        const res = await fetch("/play/mcp-health/api", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url,
            headers: headers.filter((h) => h.key.trim()),
          }),
        });
        const data = (await res.json()) as ApiResponse;
        if (!res.ok || "error" in data) {
          const msg =
            "error" in data ? data.error : `Request failed (${res.status})`;
          toast.error(msg, { id: toastId, className: "text-destructive!" });
          return;
        }
        setReport(data.report);
        setId(data.id);
        toast.success(`Check complete: ${VERDICT_LABEL[data.report.verdict]}`, {
          id: toastId,
          description: "View full request/response per step.",
          action: {
            label: "Details",
            onClick: () => router.push(`/play/mcp-health/${data.id}`),
          },
          duration: 4000,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Network error";
        toast.error(msg, { id: toastId, className: "text-destructive!" });
      }
    });
  }

  return (
    <ToolForm onSubmit={handleSubmit}>
      <Grid cols={{ base: "3", sm: "4", md: "5" }} gap="2">
        <GridItem span={{ base: "3", md: "4" }}>
          <ToolInput
            name="url"
            placeholder="https://example.com/mcp"
            defaultValue={defaultUrl}
            autoComplete="off"
            spellCheck={false}
            inputMode="url"
            required
          />
        </GridItem>
        <GridItem span={{ base: "3", sm: "1" }}>
          <ToolButton
            type="submit"
            variant="default"
            stretch
            fill
            disabled={isPending}
          >
            {isPending ? "Submitting..." : "Submit"}
          </ToolButton>
        </GridItem>
      </Grid>
      <SampleHint />
      <ToolNote>
        <Code>Content-Type: application/json</Code> and{" "}
        <Code>Accept: application/json, text/event-stream</Code> are sent on
        every request.
      </ToolNote>
      <ToolHeadersEditor
        value={headers}
        onValueChange={setHeaders}
        keyPlaceholder="Key (e.g. Authorization)"
        disabled={isPending}
      />
    </ToolForm>
  );
}

export function SampleHint() {
  return (
    <ToolNote>
      No idea where to start? Try{" "}
      {SAMPLE_URLS.map((url, i) => (
        <Fragment key={url}>
          {i > 0 && (i === SAMPLE_URLS.length - 1 ? " or " : ", ")}
          <ToolTextButton
            onClick={() => {
              const input =
                document.querySelector<HTMLInputElement>("input[name='url']");
              if (input) input.value = url;
            }}
          >
            <Code>{url}</Code>
          </ToolTextButton>
        </Fragment>
      ))}
      .
    </ToolNote>
  );
}

export function ResultTable() {
  const { report } = useMcpHealthContext();
  return <ResultTableStatic report={report} />;
}

export function ResultTableStatic({
  report,
}: {
  report: HealthCheckReport | null;
}) {
  const steps = report ? toStepRows(report) : EMPTY_STEPS;
  const okCount = steps.filter((s) => s.step.ok).length;

  return (
    <ToolTable>
      <ToolTableHeader>
        <ToolTableRow>
          <ToolTableHead width="icon" />
          <ToolTableHead>Step</ToolTableHead>
          <ToolTableHead>Latency</ToolTableHead>
          <ToolTableHead>Notes</ToolTableHead>
        </ToolTableRow>
      </ToolTableHeader>
      <ToolTableBody>
        {steps.map(({ key, label, step, note }) => {
          const row = (
            <ToolTableRow
              key={key}
              interactive={Boolean(report)}
              pointer={Boolean(report)}
            >
              <ToolTableCell>
                <StatusDot input={report ? step : null} />
              </ToolTableCell>
              <ToolTableCell>{label}</ToolTableCell>
              <ToolTableCell>
                {report && step.latencyMs > 0 ? `${step.latencyMs}ms` : "—"}
              </ToolTableCell>
              <ToolTableCell>{note ?? "—"}</ToolTableCell>
            </ToolTableRow>
          );
          return report ? (
            <StepDialog
              key={key}
              stepKey={key}
              label={label}
              step={step}
              report={report}
            >
              {row}
            </StepDialog>
          ) : (
            <Fragment key={key}>{row}</Fragment>
          );
        })}
      </ToolTableBody>
      <ToolTableCaption>
        {report
          ? `${VERDICT_LABEL[report.verdict]} — ${okCount} / ${steps.length} steps OK${
              report.initialize.serverInfo
                ? ` · ${report.initialize.serverInfo.name}@${report.initialize.serverInfo.version}`
                : ""
            } · click a row for the JSON-RPC request and response`
          : "Run a check to see results."}
      </ToolTableCaption>
    </ToolTable>
  );
}

function StepDialog({
  stepKey,
  label,
  step,
  report,
  children,
}: {
  stepKey: StepKey;
  label: string;
  step: StepResult;
  report: HealthCheckReport;
  children: React.ReactNode;
}) {
  const requestBody = STEP_REQUEST_BODIES[stepKey];
  const extras = stepDetailRows(stepKey, report);
  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <ToolDialogContent>
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>
            JSON-RPC request and the response captured during the handshake.
          </DialogDescription>
        </DialogHeader>
        <ToolDialogBody>
          <ToolTable variant="bare">
            <ToolTableBody>
              <ToolTableRow>
                <ToolTableCell>Status</ToolTableCell>
                <ToolTableCell>
                  {step.ok ? "OK" : (step.error?.code ?? "failed")}
                </ToolTableCell>
              </ToolTableRow>
              <ToolTableRow>
                <ToolTableCell>Latency</ToolTableCell>
                <ToolTableCell>
                  {step.latencyMs > 0 ? `${step.latencyMs}ms` : "—"}
                </ToolTableCell>
              </ToolTableRow>
              {extras.map(([k, v]) => (
                <ToolTableRow key={k}>
                  <ToolTableCell>{k}</ToolTableCell>
                  <ToolTableCell wrap="break">{v}</ToolTableCell>
                </ToolTableRow>
              ))}
              {step.error && (
                <ToolTableRow>
                  <ToolTableCell>Error</ToolTableCell>
                  <ToolTableCell wrap="break">
                    {step.error.code}: {step.error.message}
                  </ToolTableCell>
                </ToolTableRow>
              )}
            </ToolTableBody>
          </ToolTable>
          <Tabs defaultValue="response">
            <ToolTabsList>
              <ToolTabsTrigger value="response">Response</ToolTabsTrigger>
              <ToolTabsTrigger value="request">Request</ToolTabsTrigger>
            </ToolTabsList>
            <ToolTabsContent value="response" variant="scroll">
              <CodeBlock>
                <Code block>
                  {formatResponseBody(step.rawBody) || "(no body captured)"}
                </Code>
              </CodeBlock>
            </ToolTabsContent>
            <ToolTabsContent value="request" variant="scroll">
              <CodeBlock>
                <Code block>{JSON.stringify(requestBody, null, 2)}</Code>
              </CodeBlock>
            </ToolTabsContent>
          </Tabs>
        </ToolDialogBody>
      </ToolDialogContent>
    </Dialog>
  );
}

export function AuthChallengeCallout() {
  const { report } = useMcpHealthContext();
  if (!report || report.verdict !== "auth-required" || !report.authChallenge) {
    return null;
  }
  const challenge = report.authChallenge;
  const as = challenge.authorizationServer;
  return (
    <ToolCallout>
      <Text as="p">
        <Text as="strong">Authentication required.</Text>{" "}
        {challenge.mechanism === "oauth"
          ? "This server uses OAuth-based MCP authentication."
          : challenge.mechanism === "bearer-static"
            ? "This server expects a static Bearer token in the Authorization header."
            : "This server returned 401 without a parseable challenge — try adding an Authorization header."}
      </Text>
      {as && (
        <Text as="p">
          Authorization server: <Code>{as}</Code>{" "}
          <Anchor href={originOf(as)} target="_blank" rel="noreferrer noopener">
            (open ↗)
          </Anchor>
        </Text>
      )}
      {challenge.scopes && challenge.scopes.length > 0 && (
        <Text as="p">
          Scopes: <Code>{challenge.scopes.join(" ")}</Code>
        </Text>
      )}
    </ToolCallout>
  );
}

export function DetailsButtonLink() {
  const { report, id } = useMcpHealthContext();
  if (!report || !id) return null;
  return (
    <ToolButtonLink href={`/play/mcp-health/${id}`} grow>
      Share this report
    </ToolButtonLink>
  );
}

export function ToolsTable() {
  const { report } = useMcpHealthContext();
  if (!report?.toolsList.tools || report.toolsList.tools.length === 0) {
    return null;
  }
  return (
    <ToolsTableView
      tools={report.toolsList.tools}
      total={report.toolsList.toolCount}
      truncated={report.toolsList.truncated}
    />
  );
}

export function ToolsTableView({
  tools,
  total,
  truncated,
}: {
  tools: ToolInfo[];
  total?: number;
  truncated?: boolean;
}) {
  if (tools.length === 0) return null;
  return (
    <>
      {tools.map((t) => {
        const hints = annotationHints(t.annotations);
        return (
          <ToolDisclosure key={t.name}>
            <ToolDisclosureSummary>
              {t.name}
              {t.title ? <Text tone="muted"> — {t.title}</Text> : null}
            </ToolDisclosureSummary>
            <Text as="p">{t.description ?? "—"}</Text>
            {hints.length > 0 && (
              <ToolList muted>
                {hints.map((h: string) => (
                  <Text as="li" key={h}>
                    {h}
                  </Text>
                ))}
              </ToolList>
            )}
          </ToolDisclosure>
        );
      })}
      <ToolNote>
        {truncated
          ? `Showing first ${tools.length} of ${total ?? tools.length} tools`
          : `${tools.length} ${tools.length === 1 ? "tool" : "tools"}`}
      </ToolNote>
    </>
  );
}

function stepDetailRows(
  stepKey: StepKey,
  report: HealthCheckReport,
): [string, string][] {
  if (stepKey === "initialize") {
    const init = report.initialize;
    const rows: [string, string][] = [];
    if (init.protocolVersion) rows.push(["Protocol", init.protocolVersion]);
    if (init.serverInfo) {
      rows.push([
        "Server",
        `${init.serverInfo.name}@${init.serverInfo.version}`,
      ]);
    }
    if (typeof init.hasSessionId === "boolean") {
      rows.push(["Session ID", init.hasSessionId ? "yes" : "no"]);
    }
    if (init.capabilities) {
      const keys = Object.keys(init.capabilities);
      if (keys.length > 0) rows.push(["Capabilities", keys.join(", ")]);
    }
    return rows;
  }
  if (stepKey === "toolsList") {
    const t = report.toolsList;
    const rows: [string, string][] = [];
    if (typeof t.toolCount === "number") {
      rows.push(["Tools", String(t.toolCount)]);
    }
    if (t.truncated) rows.push(["Truncated", "yes"]);
    return rows;
  }
  return [];
}

function annotationHints(ann: ToolInfo["annotations"]): string[] {
  if (!ann) return [];
  const hints: string[] = [];
  if (ann.readOnlyHint === true) hints.push("read-only");
  if (ann.destructiveHint === true) hints.push("destructive");
  if (ann.idempotentHint === true) hints.push("idempotent");
  if (ann.openWorldHint === true) hints.push("open-world");
  return hints;
}

type StepRow = {
  key: "initialize" | "ping" | "toolsList";
  label: string;
  step: StepResult;
  note: string | null;
};

function toStepRows(report: HealthCheckReport): StepRow[] {
  return [
    {
      key: "initialize",
      label: "1. initialize",
      step: report.initialize,
      note: noteFor(report.initialize, {
        protocol: report.initialize.protocolVersion,
      }),
    },
    {
      key: "ping",
      label: "2. ping",
      step: report.ping,
      note: noteFor(report.ping),
    },
    {
      key: "toolsList",
      label: "3. tools/list",
      step: report.toolsList,
      note:
        noteFor(report.toolsList) ??
        (typeof report.toolsList.toolCount === "number"
          ? `${report.toolsList.toolCount} ${report.toolsList.toolCount === 1 ? "tool" : "tools"}`
          : null),
    },
  ];
}

function noteFor(
  step: StepResult,
  extras?: { protocol?: string },
): string | null {
  if (step.error) return step.error.code;
  if (extras?.protocol) return `protocol ${extras.protocol}`;
  return null;
}

const EMPTY_STEPS: StepRow[] = [
  {
    key: "initialize",
    label: "1. initialize",
    step: { ok: false, latencyMs: 0 },
    note: null,
  },
  {
    key: "ping",
    label: "2. ping",
    step: { ok: false, latencyMs: 0 },
    note: null,
  },
  {
    key: "toolsList",
    label: "3. tools/list",
    step: { ok: false, latencyMs: 0 },
    note: null,
  },
];

function statusDotLabel(input: boolean | null | StepResult): string {
  if (input === null) return "not run";
  if (typeof input === "boolean") return input ? "ok" : "failed";
  if (input.ok) return "ok";
  return input.error?.code ?? "failed";
}

function StatusDot({ input }: { input: boolean | null | StepResult }) {
  const label = statusDotLabel(input);
  return (
    <ToolStatusSquare
      role="img"
      aria-label={label}
      title={label}
      tone={statusDotTone(input)}
    />
  );
}

export function VerdictBar() {
  const { report } = useMcpHealthContext();
  if (!report) return <VerdictLegend />;
  return <VerdictBarStatic report={report} />;
}

export function VerdictBarStatic({ report }: { report: HealthCheckReport }) {
  return (
    <Stack direction="row" gap="2" wrap>
      <VerdictLegend />
      {report.initialize.serverInfo && (
        <Text tone="muted">
          · {report.initialize.serverInfo.name}@
          {report.initialize.serverInfo.version}
        </Text>
      )}
      {report.initialize.protocolVersion && (
        <Text tone="muted">· protocol {report.initialize.protocolVersion}</Text>
      )}
      {typeof report.toolsList.toolCount === "number" && (
        <Text tone="muted">
          · {report.toolsList.toolCount}{" "}
          {report.toolsList.toolCount === 1 ? "tool" : "tools"}
        </Text>
      )}
    </Stack>
  );
}

export function VerdictLegend() {
  const verdicts: HealthCheckReport["verdict"][] = [
    "healthy",
    "partial",
    "auth-required",
    "unreachable",
  ];
  return (
    <Stack direction="row" gap="2" wrap>
      {verdicts.map((v) => (
        <ToolLegendChip key={v} tone={VERDICT_TONE[v]}>
          {VERDICT_LABEL[v]}
        </ToolLegendChip>
      ))}
    </Stack>
  );
}
