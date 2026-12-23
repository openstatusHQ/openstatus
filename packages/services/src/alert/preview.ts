import {
  AlertAdapterError,
  decodeBody,
  mapEvent,
} from "@openstatus/alert-adapter";
import type { NativeAlert } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import type { ServiceContext } from "../context";
import { requireFeature } from "../features";
import { lowerCaseHeaders } from "./internal";
import { PreviewAlertSourceMappingInput } from "./schemas";

export type AlertMappingPreview =
  | { alerts: NativeAlert[]; ignored: number }
  | { error: string };

/** The alerts a sample maps to; writes nothing. */
export async function previewAlertSourceMapping(args: {
  ctx: ServiceContext;
  input: PreviewAlertSourceMappingInput;
}): Promise<AlertMappingPreview> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "alerts");
  const input = PreviewAlertSourceMappingInput.parse(args.input);
  try {
    return mapEvent({
      mapping: input.mapping,
      body: decodeBody(input.decode, input.sample.body),
      headers: lowerCaseHeaders(input.sample.headers),
    });
  } catch (error) {
    if (error instanceof AlertAdapterError) return { error: error.message };
    throw error;
  }
}
