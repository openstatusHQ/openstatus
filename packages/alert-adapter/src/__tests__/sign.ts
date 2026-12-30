const encoder = new TextEncoder();

export async function hmac(
  secret: string,
  value: string,
  encoding: "hex" | "base64" = "hex",
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(value)),
  );
  if (encoding === "base64") return btoa(String.fromCharCode(...bytes));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
