// Product tokens the official clients send, checked in order. A new client
// only has to lead its User-Agent with one of them; the value is the `client`
// property on every analytics event of the request.
const CLIENTS: [RegExp, string][] = [
  [/^openstatus-cli\//i, "cli"],
  [/terraform-provider-openstatus|^terraform\//i, "terraform"],
  [/pulumi/i, "pulumi"],
  [/^openstatus-(sdk-)?(node|js)\//i, "sdk-node"],
  [/^openstatus-(sdk-)?go\//i, "sdk-go"],
  [/^openstatus-(sdk-)?python\//i, "sdk-python"],
  // Unbranded transports: the ConnectRPC defaults, then plain HTTP tools.
  [/^connect-go\//i, "connect-go"],
  [/^connect-es\//i, "connect-es"],
  [/^connect-python\//i, "connect-python"],
  [/^curl\//i, "curl"],
  [/^(node|undici|bun|deno|axios)\b/i, "node"],
  [/^(python-requests|python-httpx|python-urllib|aiohttp)\b/i, "python"],
  [/^go-http-client\//i, "go"],
  [/^mozilla\//i, "browser"],
];

/**
 * What made an API request, from its User-Agent: `terraform`, `cli`, an SDK,
 * or the bare transport when the client does not name itself. `other` for
 * anything unrecognised, `unknown` without a User-Agent.
 */
export function apiClient(headers: Headers): string {
  const userAgent = headers.get("user-agent")?.trim();
  if (!userAgent) return "unknown";
  return CLIENTS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? "other";
}
