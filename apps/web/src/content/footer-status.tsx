"use client";

import type { StatusResponse } from "@openstatus/react";
import { useQuery } from "@tanstack/react-query";

import {
  SiteFooterStatusLink,
  type SiteFooterStatusTone,
} from "../components/content/site/footer";

export function FooterStatus() {
  const { data } = useQuery({
    queryKey: ["footer-status"],
    queryFn: async () => {
      const res = await fetch(
        "https://api.openstatus.dev/public/status/status",
      );
      if (!res.ok) return { status: "unknown" as const };
      return (await res.json()) as StatusResponse;
    },
    refetchInterval: 60000, // Refetch every 60 seconds
    staleTime: 60000,
  });

  const status = data?.status ?? "unknown";

  return (
    <SiteFooterStatusLink
      href="https://status.openstatus.dev"
      tone={STATUS[status].tone}
    >
      {STATUS[status].label}
    </SiteFooterStatusLink>
  );
}

const STATUS = {
  operational: {
    tone: "success",
    label: "Operational",
  },
  degraded_performance: {
    tone: "warning",
    label: "Degraded Performance",
  },
  partial_outage: {
    tone: "warning",
    label: "Partial Outage",
  },
  major_outage: {
    tone: "destructive",
    label: "Major Outage",
  },
  under_maintenance: {
    tone: "info",
    label: "Under Maintenance",
  },
  unknown: { tone: "neutral", label: "Unknown" },
  incident: {
    tone: "warning",
    label: "Incident",
  },
} satisfies Record<
  StatusResponse["status"],
  { tone: SiteFooterStatusTone; label: string }
>;
