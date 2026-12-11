/**
 * IPv4 only: Fly's edge arrives over IPv4 and sets `fly-client-ip`. The private
 * IPv6 network (6PN) skips the edge, so a caller there could forge that header.
 */
export const LISTEN_HOSTNAME = "0.0.0.0";

export function listenOptions(port: number): {
  port: number;
  hostname: string;
} {
  return { port, hostname: LISTEN_HOSTNAME };
}
