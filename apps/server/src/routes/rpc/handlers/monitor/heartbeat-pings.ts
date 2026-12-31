import type { HeartbeatPing } from "@openstatus/proto/monitor/v1";
import type { HeartbeatPingLog } from "@openstatus/services/monitor";

import { stringToHeartbeatPingKind } from "./converters";

export function toHeartbeatPing(
  ping: HeartbeatPingLog,
  monitorId: number,
): HeartbeatPing {
  return {
    $typeName: "openstatus.monitor.v1.HeartbeatPing",
    id: ping.id,
    monitorId: String(monitorId),
    timestamp: BigInt(ping.timestamp),
    kind: stringToHeartbeatPingKind(ping.kind),
    method: ping.method,
    ip: ping.ip ?? undefined,
    userAgent: ping.userAgent ?? undefined,
    headers: ping.headers,
    body: ping.body ?? undefined,
    bodyTruncated: ping.bodyTruncated,
  };
}
