import type { SenderDomainStatus } from "@openstatus/db/src/schema/pages/constants";
import { EmailClient } from "@openstatus/emails";
import { TRPCError } from "@trpc/server";

import { env } from "../env";

// Resend domain helpers for page sender domains. Like the Vercel ones in
// ./vercel.ts they stay at the transport layer.
const resend = new EmailClient({ apiKey: env.RESEND_API_KEY }).client;

export type SenderDomainRecord = {
  record: string;
  type: string;
  name: string;
  value: string;
  ttl: string;
  status: string;
  priority?: number;
};

export type SenderDomainDetails = {
  id: string;
  name: string;
  status: SenderDomainStatus;
  records: SenderDomainRecord[];
};

function toDetails(data: {
  id: string;
  name: string;
  status: SenderDomainStatus;
  records?: SenderDomainRecord[];
}): SenderDomainDetails {
  return {
    id: data.id,
    name: data.name,
    status: data.status,
    records: (data.records ?? []).map((r) => ({
      record: r.record,
      type: r.type,
      name: r.name,
      value: r.value,
      ttl: r.ttl,
      status: r.status,
      priority: r.priority,
    })),
  };
}

function fail(action: string, error: { name: string; message: string }): never {
  console.error(`Resend ${action} failed`, error);
  if (error.name === "validation_error" || error.name === "invalid_parameter") {
    throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
  }
  throw new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message: "Could not reach the email provider. Please try again.",
  });
}

export async function createSenderDomain(
  name: string,
): Promise<SenderDomainDetails> {
  const { data, error } = await resend.domains.create({ name });
  if (error || !data) return fail("domain create", error ?? unknownError);
  return toDetails(data);
}

export async function getSenderDomain(
  id: string,
): Promise<SenderDomainDetails | null> {
  const { data, error } = await resend.domains.get(id);
  if (error?.name === "not_found") return null;
  if (error || !data) return fail("domain get", error ?? unknownError);
  return toDetails(data);
}

export async function verifySenderDomain(id: string): Promise<void> {
  const { error } = await resend.domains.verify(id);
  if (error) fail("domain verify", error);
}

/** Best-effort: a domain left on Resend is harmless, a failed save is not. */
export async function removeSenderDomain(id: string): Promise<void> {
  try {
    const { error } = await resend.domains.remove(id);
    if (error && error.name !== "not_found") {
      console.error("Failed to remove sender domain from Resend", {
        id,
        error,
      });
    }
  } catch (err) {
    console.error("Failed to remove sender domain from Resend", { id, err });
  }
}

const unknownError = { name: "unknown", message: "No data returned" };
