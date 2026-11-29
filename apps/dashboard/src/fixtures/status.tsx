import { Stack } from "@openstatus/ui/components/custom/stack";

import { StatusBadge } from "@/components/common/status/badge";
import { StatusDot } from "@/components/common/status/dot";
import { StatusReportStatus } from "@/components/common/status/report-status";
import { StatusSquare } from "@/components/common/status/square";

const VARIANTS = [
  "default",
  "success",
  "warning",
  "destructive",
  "info",
] as const;

const REPORT_STATUSES = [
  "investigating",
  "identified",
  "monitoring",
  "resolved",
];

export function StatusFixture() {
  return (
    <Stack gap="4">
      <Stack direction="row" gap="3" align="center">
        {VARIANTS.map((variant) => (
          <StatusDot key={variant} variant={variant} />
        ))}
        {VARIANTS.map((variant) => (
          <StatusDot key={variant} variant={variant} shape="square" size="sm" />
        ))}
      </Stack>
      <Stack direction="row" gap="2" align="center" wrap>
        {VARIANTS.map((variant) => (
          <StatusBadge key={variant} variant={variant}>
            {variant}
          </StatusBadge>
        ))}
      </Stack>
      <Stack direction="row" gap="2" align="center" wrap>
        {VARIANTS.map((variant) => (
          <StatusBadge key={variant} variant={variant} dot>
            {variant}
          </StatusBadge>
        ))}
      </Stack>
      <Stack direction="row" gap="4" align="center" wrap>
        {VARIANTS.map((variant) => (
          <StatusBadge key={variant} variant={variant} plain>
            {variant}
          </StatusBadge>
        ))}
      </Stack>
      <Stack direction="row" gap="2" align="center">
        <StatusSquare status="success" />
        <StatusSquare status="degraded" />
        <StatusSquare status="error" />
        <StatusSquare status={null} />
      </Stack>
      <Stack direction="row" gap="4" align="center" wrap>
        {REPORT_STATUSES.map((status) => (
          <StatusReportStatus key={status} status={status} />
        ))}
      </Stack>
    </Stack>
  );
}
