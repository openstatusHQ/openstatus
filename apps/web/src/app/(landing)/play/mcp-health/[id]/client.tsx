"use client";

import {
  ResultTableStatic,
  ToolsTableView,
  VerdictBarStatic,
} from "@/app/(landing)/play/mcp-health/client";
import { ToolSections } from "@/components/content/tool/page";
import type { HealthCheckReport } from "@/lib/mcp/health-check";

export function Table({ data }: { data: HealthCheckReport }) {
  return (
    <ToolSections>
      <VerdictBarStatic report={data} />
      <ResultTableStatic report={data} />
      {data.toolsList.tools && data.toolsList.tools.length > 0 && (
        <ToolsTableView
          tools={data.toolsList.tools}
          total={data.toolsList.toolCount}
          truncated={data.toolsList.truncated}
        />
      )}
    </ToolSections>
  );
}
