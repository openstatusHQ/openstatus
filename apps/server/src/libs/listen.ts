/**
 * IPv4 only, on purpose. Fly's edge reaches a machine over IPv4 and stamps
 * `fly-client-ip` on the way in; the organisation's private network (6PN,
 * `<app>.internal`) is IPv6 and skips the edge, so a caller there could set
 * that header to anything. Node's default (`::`) listens on both.
 */
export const LISTEN_HOSTNAME = "0.0.0.0";

export function listenOptions(port: number): {
  port: number;
  hostname: string;
} {
  return { port, hostname: LISTEN_HOSTNAME };
}
