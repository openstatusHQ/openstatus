"use client";

import type { DomainVerificationStatusProps } from "@openstatus/api/src/router/domain";

import { DomainStatusGlyph } from "@/components/content/status-page/domain-setup";

export function DomainStatusIcon({
  status,
  loading,
}: {
  status?: DomainVerificationStatusProps;
  loading?: boolean;
}) {
  if (loading) return <DomainStatusGlyph state="loading" />;
  if (status === "Valid Configuration") {
    return <DomainStatusGlyph state="success" />;
  }
  if (
    status === "Pending Verification" ||
    status === "Generating SSL Certificate"
  ) {
    return <DomainStatusGlyph state="warning" />;
  }
  return <DomainStatusGlyph state="destructive" />;
}
