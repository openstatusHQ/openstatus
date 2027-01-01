// Test double for @openstatus/tinybird, swapped in via --import-map. Overrides
// OSTinybird with a no-network stub backed by `__tinybirdMockData/Calls`, while
// re-exporting the real Tinybird/AuditLog/etc. for code that imports them.
export * from "@openstatus/tinybird-real";

import {
  heartbeatPingMock,
  tinybirdMockCalls as calls,
  tinybirdMockData as data,
} from "./state.ts";

const empty = () => Promise.resolve({ data: [] });

export class OSTinybird {
  get legacy_httpStatus45d() {
    return empty;
  }
  get legacy_tcpStatus45d() {
    return empty;
  }
  get httpStatus15m() {
    return empty;
  }
  get tcpStatus15m() {
    return empty;
  }
  get dnsStatus15m() {
    return empty;
  }
  get icmpStatus15m() {
    return empty;
  }
  get grpcStatus15m() {
    return empty;
  }
  get httpListBiweekly() {
    return (params: unknown) => {
      calls.httpListBiweekly.push(params);
      return Promise.resolve({ data: data.httpListBiweekly });
    };
  }
  get httpGetBiweekly() {
    return (params: unknown) => {
      calls.httpGetBiweekly.push(params);
      return Promise.resolve({ data: data.httpGetBiweekly });
    };
  }
  get httpMetricsDaily() {
    return empty;
  }
  get httpMetricsWeekly() {
    return empty;
  }
  get httpMetricsBiweekly() {
    return empty;
  }
  get tcpMetricsDaily() {
    return empty;
  }
  get tcpMetricsWeekly() {
    return empty;
  }
  get tcpMetricsBiweekly() {
    return empty;
  }
  get dnsMetricsDaily() {
    return empty;
  }
  get dnsMetricsWeekly() {
    return empty;
  }
  get dnsMetricsBiweekly() {
    return empty;
  }
  get heartbeatStatus45d() {
    return empty;
  }
  get heartbeatStatus15m() {
    return empty;
  }
  get heartbeatList() {
    return (params: (typeof heartbeatPingMock.calls)[number]) => {
      heartbeatPingMock.calls.push(params);
      const rows = heartbeatPingMock.rows;
      // like the pipe: `offset` pages by position and adds the window's count
      if (params.offset === undefined) return Promise.resolve({ data: rows });
      return Promise.resolve({
        data: rows
          .slice(params.offset, params.offset + params.limit)
          .map((row) => ({ ...row, total: rows.length })),
      });
    };
  }
  get publishHeartbeatPing() {
    return () => Promise.resolve({ successful_rows: 0, quarantined_rows: 0 });
  }
}
