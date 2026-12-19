"use client";

import type { RouterOutputs } from "@openstatus/api";
import type { PrivateLocation } from "@openstatus/db/src/schema";
import { getRegionInfo } from "@openstatus/regions";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";

import { IconCloudProvider } from "@/components/common/monitor/icon-cloud-provider";
import { StatusSquare } from "@/components/common/status/square";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellNumber } from "@/components/common/table-cell/number";
import { BlockWrapper } from "@/components/content/layout/block-wrapper";
import {
  KeyValueTable,
  KeyValueTableBlock,
  KeyValueTableNote,
  KeyValueTablePre,
  KeyValueTableRow,
  KeyValueTableSection,
  KeyValueTableShare,
  KeyValueTableTabs,
  KeyValueTableTabsPanel,
} from "@/components/content/table/key-value-table";
import { getStatusCodeVariant } from "@/data/status-codes";
import { formatMilliseconds, formatPercentage } from "@/lib/formatter";

type StoredResponseLog = RouterOutputs["tinybird"]["get"]["data"][number];

// On-demand checks (onboarding, test runs) have no stored attempt count.
type WithOptionalAttempts<T> = T extends { attempts: number }
  ? Omit<T, "attempts"> & { attempts?: number }
  : never;

export type ResponseLog = WithOptionalAttempts<StoredResponseLog>;

export type HeartbeatPing = NonNullable<
  RouterOutputs["monitor"]["heartbeatPings"]
>["data"][number];

/** Only a ping has a `kind`; a check's log is discriminated by `type`. */
export function isHeartbeatPing(row: object): row is HeartbeatPing {
  return "kind" in row;
}

export function DataTableBasics({
  data,
  privateLocations,
}: {
  data: ResponseLog;
  privateLocations?: PrivateLocation[];
}) {
  if (data.type === "http") {
    return (
      <DataTableBasicsHTTP data={data} privateLocations={privateLocations} />
    );
  }
  if (data.type === "tcp") {
    return (
      <DataTableBasicsTCP data={data} privateLocations={privateLocations} />
    );
  }
  if (data.type === "dns") {
    return (
      <DataTableBasicsDNS data={data} privateLocations={privateLocations} />
    );
  }
  if (data.type === "icmp") {
    return (
      <DataTableBasicsICMP data={data} privateLocations={privateLocations} />
    );
  }
  if (data.type === "grpc") {
    return (
      <DataTableBasicsGRPC data={data} privateLocations={privateLocations} />
    );
  }
  return null;
}

export function DataTableBasicsHTTP({
  data,
  privateLocations,
}: {
  data: Extract<ResponseLog, { type: "http" }> & {
    trigger?: "cron" | "api" | "test" | null;
  };
  privateLocations?: PrivateLocation[];
}) {
  const privateLocataion = privateLocations?.find(
    (location) => String(location.id) === String(data.region),
  );
  const regionConfig = getRegionInfo(data.region, {
    location: privateLocataion?.name,
  });
  return (
    <KeyValueTable>
      <KeyValueTableSection>Request</KeyValueTableSection>
      {/* TODO: add colored square like list (see columns) */}
      <KeyValueTableRow label="Result">
        <BasicsResult status={data?.requestStatus} />
      </KeyValueTableRow>
      {data.id ? (
        <KeyValueTableRow label="ID">{data.id}</KeyValueTableRow>
      ) : null}
      <KeyValueTableRow label="Timestamp">
        <TableCellDate value={new Date(data.timestamp)} tone="foreground" />
      </KeyValueTableRow>
      <KeyValueTableRow label="URL">{data.url}</KeyValueTableRow>
      {/* TODO: store method in TB 🤦 */}
      <KeyValueTableRow label="Status">
        <TableCellNumber
          value={data.statusCode}
          variant={getStatusCodeVariant(data.statusCode)}
        />
      </KeyValueTableRow>
      <KeyValueTableRow label="Latency">
        <TableCellNumber value={data?.latency} unit="ms" />
      </KeyValueTableRow>
      <KeyValueTableRow label="Region">
        {regionConfig?.code}{" "}
        <Text tone="muted" size="xs">
          {regionConfig?.location} {regionConfig?.flag}
        </Text>
      </KeyValueTableRow>
      <KeyValueTableRow label="Cloud provider" inline>
        <IconCloudProvider provider={regionConfig?.provider} nudge />
        <Text tone="muted">{regionConfig?.provider}</Text>
      </KeyValueTableRow>
      {data.trigger ? (
        <KeyValueTableRow label="Trigger">{data?.trigger}</KeyValueTableRow>
      ) : null}
      {data.attempts !== undefined ? (
        <KeyValueTableRow label="Attempts">{data.attempts}</KeyValueTableRow>
      ) : null}
      {data.headers ? (
        <BasicsRecordRows
          title="Headers"
          records={Object.entries(data?.headers ?? {})}
          raw={data?.headers}
        />
      ) : null}
      {data.timing ? (
        <>
          <KeyValueTableSection>Timing</KeyValueTableSection>
          {Object.entries(data?.timing ?? {}).map(([key, value], index) => {
            const share = value / (data?.latency || 100);
            return (
              <KeyValueTableRow
                key={key}
                label={<Text transform="uppercase">{key}</Text>}
              >
                <KeyValueTableShare
                  share={share}
                  percentage={formatPercentage(share)}
                  value={formatMilliseconds(value)}
                  index={index}
                />
              </KeyValueTableRow>
            );
          })}
        </>
      ) : null}
      {data?.message ? (
        <BasicsPreRows title="Message">{data.message}</BasicsPreRows>
      ) : null}
      {data.body ? (
        <>
          <KeyValueTableSection>Body</KeyValueTableSection>
          <KeyValueTableBlock>
            <BlockWrapper autoOpen>
              <KeyValueTablePre>{data.body}</KeyValueTablePre>
            </BlockWrapper>
          </KeyValueTableBlock>
        </>
      ) : null}
      <BasicsAssertionRows
        assertions={data.assertions}
        empty="Default status code 2xx assertion"
      />
    </KeyValueTable>
  );
}

type BasicsRequestFields = {
  id?: string | null;
  requestStatus?: string | null;
  /** Shown instead of the status when the two differ, e.g. a ping's "failed". */
  resultLabel?: string;
  /** when the check ran: the time its row in the table shows */
  timestamp: number;
};

type BasicsLocationFields = {
  region: string;
  trigger?: "cron" | "api" | "test" | null;
  attempts?: number;
};

function BasicsTable({ children }: { children: React.ReactNode }) {
  return (
    <KeyValueTable>
      <KeyValueTableSection>Request</KeyValueTableSection>
      {children}
    </KeyValueTable>
  );
}

function BasicsRow({
  label,
  children,
  inline,
}: {
  label: string;
  children: React.ReactNode;
  inline?: boolean;
}) {
  return (
    <KeyValueTableRow label={label} labelOverflow="truncate" inline={inline}>
      {children}
    </KeyValueTableRow>
  );
}

function BasicsResult({
  status,
  label,
}: {
  status?: string | null;
  label?: string;
}) {
  return (
    <Stack direction="row" align="center" gap="2">
      <StatusSquare status={status} />
      <Text as="div" transform="capitalize">
        {label ?? status ?? "unknown"}
      </Text>
    </Stack>
  );
}

function BasicsPreRows({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <KeyValueTableSection>{title}</KeyValueTableSection>
      <KeyValueTableBlock>
        <KeyValueTablePre>{children}</KeyValueTablePre>
      </KeyValueTableBlock>
    </>
  );
}

function BasicsRecordRows({
  title,
  records,
  raw,
}: {
  title: string;
  records: [string, React.ReactNode][];
  raw: unknown;
}) {
  return (
    <>
      <KeyValueTableSection>{title}</KeyValueTableSection>
      <KeyValueTableBlock hover={false}>
        <KeyValueTableTabs>
          <KeyValueTableTabsPanel value="table">
            <KeyValueTable>
              {records.map(([key, value]) => (
                <KeyValueTableRow key={key} label={key} labelOverflow="scroll">
                  {value}
                </KeyValueTableRow>
              ))}
            </KeyValueTable>
          </KeyValueTableTabsPanel>
          <KeyValueTableTabsPanel value="raw">
            <KeyValueTablePre padding="md">
              {JSON.stringify(raw, null, 2)}
            </KeyValueTablePre>
          </KeyValueTableTabsPanel>
        </KeyValueTableTabs>
      </KeyValueTableBlock>
    </>
  );
}

function BasicsAssertionRows({
  assertions,
  empty,
}: {
  assertions?: string | null;
  empty: string;
}) {
  if (!assertions) return null;

  return (
    <>
      <KeyValueTableSection>Assertions</KeyValueTableSection>
      <KeyValueTableBlock>
        {assertions === "[]" ? (
          <KeyValueTableNote>{empty}</KeyValueTableNote>
        ) : (
          <KeyValueTablePre>
            {JSON.stringify(assertions, null, 2)}
          </KeyValueTablePre>
        )}
      </KeyValueTableBlock>
    </>
  );
}

function BasicsRequestRows({ data }: { data: BasicsRequestFields }) {
  return (
    <>
      {/* TODO: add colored square like list (see columns) */}
      <BasicsRow label="Result">
        <BasicsResult status={data?.requestStatus} label={data.resultLabel} />
      </BasicsRow>
      {data.id ? <BasicsRow label="ID">{data.id}</BasicsRow> : null}
      <BasicsRow label="Timestamp">
        <TableCellDate value={new Date(data.timestamp)} tone="foreground" />
      </BasicsRow>
    </>
  );
}

function BasicsLocationRows({
  data,
  privateLocations,
}: {
  data: BasicsLocationFields;
  privateLocations?: PrivateLocation[];
}) {
  const privateLocation = privateLocations?.find(
    (location) => String(location.id) === String(data.region),
  );
  const regionConfig = getRegionInfo(data.region, {
    location: privateLocation?.name,
  });

  return (
    <>
      <BasicsRow label="Region">
        {regionConfig?.flag} {regionConfig?.code}{" "}
        <Text tone="muted">{regionConfig?.location}</Text>
      </BasicsRow>
      <BasicsRow label="Cloud provider" inline>
        <IconCloudProvider provider={regionConfig?.provider} nudge />
        <Text tone="muted">{regionConfig?.provider}</Text>
      </BasicsRow>
      {data.trigger ? (
        <BasicsRow label="Trigger">{data?.trigger}</BasicsRow>
      ) : null}
      {data.attempts !== undefined ? (
        <BasicsRow label="Attempts">{data.attempts}</BasicsRow>
      ) : null}
    </>
  );
}

function BasicsErrorMessageRows({
  errorMessage,
}: {
  errorMessage?: string | null;
}) {
  if (!errorMessage) return null;

  return <BasicsPreRows title="Error message">{errorMessage}</BasicsPreRows>;
}

export function DataTableBasicsTCP({
  data,
  privateLocations,
}: {
  data: Extract<ResponseLog, { type: "tcp" }> & {
    trigger?: "cron" | "api" | "test" | null;
  };
  privateLocations?: PrivateLocation[];
}) {
  return (
    <BasicsTable>
      <BasicsRequestRows data={data} />
      <BasicsRow label="URI">{data.uri}</BasicsRow>
      <BasicsRow label="Latency">
        <TableCellNumber value={data?.latency} unit="ms" />
      </BasicsRow>
      <BasicsLocationRows data={data} privateLocations={privateLocations} />
      <BasicsErrorMessageRows errorMessage={data?.errorMessage} />
    </BasicsTable>
  );
}

export function DataTableBasicsHeartbeat({ data }: { data: HeartbeatPing }) {
  const headers = Object.entries(data.headers);

  return (
    <BasicsTable>
      <BasicsRequestRows
        data={{
          id: data.id,
          requestStatus: data.kind === "fail" ? "error" : "success",
          resultLabel: data.kind === "fail" ? "failed" : "success",
          timestamp: data.timestamp,
        }}
      />
      <BasicsRow label="Method">{data.method}</BasicsRow>
      <BasicsRow label="IP">
        {data.ip ?? <Text tone="muted">Unknown</Text>}
      </BasicsRow>
      <BasicsRow label="User agent">
        {data.userAgent ?? <Text tone="muted">None</Text>}
      </BasicsRow>
      {headers.length > 0 ? (
        <>
          <KeyValueTableSection>Headers</KeyValueTableSection>
          {headers.map(([name, value]) => (
            <BasicsRow key={name} label={name}>
              {value}
            </BasicsRow>
          ))}
        </>
      ) : null}
      {data.body ? (
        <BasicsPreRows
          title={data.bodyTruncated ? "Body (truncated at 10 KB)" : "Body"}
        >
          {data.body}
        </BasicsPreRows>
      ) : null}
    </BasicsTable>
  );
}

export function DataTableBasicsICMP({
  data,
  privateLocations,
}: {
  data: Extract<ResponseLog, { type: "icmp" }> & {
    trigger?: "cron" | "api" | "test" | null;
  };
  privateLocations?: PrivateLocation[];
}) {
  const packetLoss =
    data.packetsSent > 0
      ? (data.packetsSent - data.packetsReceived) / data.packetsSent
      : 0;

  return (
    <BasicsTable>
      <BasicsRequestRows data={data} />
      <BasicsRow label="Host">{data.uri}</BasicsRow>
      <BasicsRow label="Latency (avg)">
        <TableCellNumber value={data?.latency} unit="ms" />
      </BasicsRow>
      <BasicsRow label="Latency (min / max)">
        {formatMilliseconds(data.latencyMin)} /{" "}
        {formatMilliseconds(data.latencyMax)}
      </BasicsRow>
      <BasicsRow label="Packets">
        {data.packetsReceived} / {data.packetsSent} received
      </BasicsRow>
      <BasicsRow label="Packet loss">{formatPercentage(packetLoss)}</BasicsRow>
      <BasicsLocationRows data={data} privateLocations={privateLocations} />
      <BasicsErrorMessageRows errorMessage={data?.errorMessage} />
    </BasicsTable>
  );
}

export function DataTableBasicsGRPC({
  data,
  privateLocations,
}: {
  data: Extract<ResponseLog, { type: "grpc" }> & {
    trigger?: "cron" | "api" | "test" | null;
  };
  privateLocations?: PrivateLocation[];
}) {
  return (
    <BasicsTable>
      <BasicsRequestRows data={data} />
      <BasicsRow label="Host:Port">{data.uri}</BasicsRow>
      <BasicsRow label="Service">
        {data.service ? (
          data.service
        ) : (
          <Text tone="muted">overall server health</Text>
        )}
      </BasicsRow>
      <BasicsRow label="Serving status">
        {data.servingStatus ?? <Text tone="muted">no answer</Text>}
      </BasicsRow>
      <BasicsRow label="gRPC Code">
        {data.grpcCode ?? <Text tone="muted">N/A</Text>}
      </BasicsRow>
      <BasicsRow label="Latency">
        <TableCellNumber value={data?.latency} unit="ms" />
      </BasicsRow>
      <BasicsLocationRows data={data} privateLocations={privateLocations} />
      <BasicsErrorMessageRows errorMessage={data?.errorMessage} />
    </BasicsTable>
  );
}

export function DataTableBasicsDNS({
  data,
  privateLocations,
}: {
  data: Extract<ResponseLog, { type: "dns" }> & {
    trigger?: "cron" | "api" | "test" | null;
  };
  privateLocations?: PrivateLocation[];
}) {
  return (
    <BasicsTable>
      <BasicsRequestRows data={data} />
      <BasicsRow label="URI">{data.uri}</BasicsRow>
      <BasicsRow label="Latency">
        <TableCellNumber value={data?.latency} unit="ms" />
      </BasicsRow>
      <BasicsLocationRows data={data} privateLocations={privateLocations} />
      {data?.records ? (
        <BasicsRecordRows
          title="Records"
          records={Object.entries(data?.records ?? {}).map(([key, value]) => [
            key.toUpperCase(),
            Array.isArray(value) ? value.join(", ") : value,
          ])}
          raw={data?.records}
        />
      ) : null}
      <BasicsErrorMessageRows errorMessage={data?.errorMessage} />
      <BasicsAssertionRows assertions={data.assertions} empty="No assertions" />
    </BasicsTable>
  );
}
