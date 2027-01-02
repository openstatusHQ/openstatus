import { isValidElement } from "react";
import { render } from "react-email";
import type {
  CreateBatchOptions,
  CreateBatchRequestOptions,
  CreateEmailOptions,
  CreateEmailRequestOptions,
} from "resend";

import type {
  EmailBatchResult,
  EmailError,
  EmailSendResult,
} from "./provider-types";

export const MAILKITE_SEND_URL = "https://api.mailkite.dev/v1/send";

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

type MailKiteRequestBody = {
  from: string;
  to: string | string[];
  subject?: string;
  html?: string;
  text?: string;
  replyTo?: string;
  cc?: string | string[];
  bcc?: string | string[];
  headers?: Record<string, string>;
  attachments?: unknown[];
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function singleReplyTo(
  value: string | string[] | undefined,
): string | undefined {
  return Array.isArray(value) ? value.join(", ") : value;
}

function serializeAttachments(
  attachments: NonNullable<
    Extract<CreateEmailOptions, { html?: string }>["attachments"]
  >,
) {
  return attachments.map((attachment) => {
    const { content } = attachment;
    if (content === undefined || typeof content === "string") {
      return attachment;
    }
    const bytes =
      content instanceof ArrayBuffer ? new Uint8Array(content) : content;
    return {
      ...attachment,
      content: Buffer.from(bytes).toString("base64"),
    };
  });
}

function errorNameForStatus(status: number, bodyName?: string): string {
  if (status === 429) return "rate_limit_exceeded";
  if (status === 400 || status === 422) {
    return bodyName ?? "validation_error";
  }
  if (status === 401 || status === 403) {
    return bodyName ?? (status === 401 ? "invalid_api_key" : "invalid_access");
  }
  return bodyName ?? "application_error";
}

function errorFromBody(status: number, body: unknown): EmailError {
  const root = asRecord(body);
  const nested = asRecord(root?.error);
  const bodyName =
    stringField(root?.name) ??
    stringField(root?.code) ??
    stringField(nested?.name) ??
    stringField(nested?.code);
  const bodyMessage =
    stringField(root?.message) ??
    stringField(nested?.message) ??
    stringField(root?.error);
  return {
    name: errorNameForStatus(status, bodyName),
    message: bodyMessage ?? `MailKite request failed with HTTP ${status}`,
    statusCode: status,
  };
}

export class MailKiteClient {
  private readonly apiKey: string;
  private readonly fetchImpl: FetchLike;

  public readonly emails: {
    send: (
      payload: CreateEmailOptions,
      requestOptions?: CreateEmailRequestOptions,
    ) => Promise<EmailSendResult>;
  };

  public readonly batch: {
    send: (
      payloads: CreateBatchOptions,
      requestOptions?: CreateBatchRequestOptions,
    ) => Promise<EmailBatchResult>;
  };

  constructor(opts: { apiKey: string; fetch?: FetchLike }) {
    if (!opts.apiKey.trim()) {
      throw new Error("MailKite API key is required");
    }
    this.apiKey = opts.apiKey;
    this.fetchImpl = opts.fetch ?? ((input, init) => fetch(input, init));
    this.emails = {
      send: (payload, requestOptions) =>
        this.sendEmail(payload, requestOptions),
    };
    this.batch = {
      send: (payloads, requestOptions) =>
        this.sendBatch(payloads, requestOptions),
    };
  }

  private async sendEmail(
    payload: CreateEmailOptions,
    requestOptions?: CreateEmailRequestOptions,
  ): Promise<EmailSendResult> {
    if ("template" in payload && payload.template) {
      return {
        data: null,
        error: {
          name: "validation_error",
          message: "MailKite does not support Resend templates",
        },
      };
    }

    const htmlFromReact =
      payload.html === undefined && isValidElement(payload.react)
        ? await render(payload.react)
        : undefined;
    const html = payload.html ?? htmlFromReact;

    if (!payload.from || !payload.to) {
      return {
        data: null,
        error: {
          name: "validation_error",
          message: "MailKite requires from and to",
        },
      };
    }

    const body: MailKiteRequestBody = {
      from: payload.from,
      to: payload.to,
      ...(payload.subject !== undefined ? { subject: payload.subject } : {}),
      ...(html !== undefined ? { html } : {}),
      ...(payload.text !== undefined ? { text: payload.text } : {}),
      ...(payload.replyTo !== undefined
        ? { replyTo: singleReplyTo(payload.replyTo) }
        : {}),
      ...(payload.cc !== undefined ? { cc: payload.cc } : {}),
      ...(payload.bcc !== undefined ? { bcc: payload.bcc } : {}),
      ...(payload.headers !== undefined ? { headers: payload.headers } : {}),
      ...(payload.attachments !== undefined
        ? { attachments: serializeAttachments(payload.attachments) }
        : {}),
    };

    let response: Response;
    try {
      response = await this.fetchImpl(MAILKITE_SEND_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(body),
        signal: requestOptions?.signal,
      });
    } catch (error) {
      return {
        data: null,
        error: {
          name: "application_error",
          message:
            error instanceof Error ? error.message : "MailKite request failed",
        },
      };
    }

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      parsed = undefined;
    }

    if (!response.ok) {
      return {
        data: null,
        error:
          parsed !== undefined
            ? errorFromBody(response.status, parsed)
            : {
                name: errorNameForStatus(response.status),
                message: `MailKite request failed with HTTP ${response.status}`,
                statusCode: response.status,
              },
      };
    }

    if (parsed === undefined) {
      return {
        data: null,
        error: {
          name: "application_error",
          message: `MailKite returned an invalid response (HTTP ${response.status})`,
          statusCode: response.status,
        },
      };
    }

    const record = asRecord(parsed);
    const id = stringField(record?.id);
    if (!id) {
      return {
        data: null,
        error: {
          name: "application_error",
          message: "MailKite response did not include a message id",
          statusCode: response.status,
        },
      };
    }
    const status = stringField(record?.status);
    return { data: status ? { id, status } : { id }, error: null };
  }

  private async sendBatch(
    payloads: CreateBatchOptions,
    requestOptions?: CreateBatchRequestOptions,
  ): Promise<EmailBatchResult> {
    const results: Array<{ id: string; status?: string }> = [];
    for (const payload of payloads) {
      const result = await this.sendEmail(payload, requestOptions);
      if (result.error) return { data: null, error: result.error };
      if (result.data) results.push(result.data);
    }
    return { data: { data: results }, error: null };
  }
}
