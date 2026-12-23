import type { AlertSourceDecode } from "@openstatus/db/src/schema/alerts/constants";

import { AlertAdapterError } from "./error";

export function decodeBody(
  decode: AlertSourceDecode,
  rawBody: string,
): unknown {
  switch (decode) {
    case "json":
      try {
        return JSON.parse(rawBody);
      } catch {
        throw new AlertAdapterError("Body is not valid JSON.");
      }
    case "form":
      return Object.fromEntries(new URLSearchParams(rawBody));
  }
}
