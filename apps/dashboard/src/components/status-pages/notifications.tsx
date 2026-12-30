"use client";

import { useQuery } from "@tanstack/react-query";

import {
  PropertyItem,
  PropertySection,
} from "@/components/content/detail/properties";
import { formatNumber } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";

/** Who is told when something is published on the page. */
export function Notifications({ pageId }: { pageId: number }) {
  const trpc = useTRPC();
  const {
    data: subscribers,
    isPending,
    isError,
  } = useQuery(trpc.pageSubscriber.list.queryOptions({ pageId }));
  const active =
    subscribers?.filter(
      (s) => s.acceptedAt !== null && s.unsubscribedAt === null,
    ) ?? [];

  return (
    <PropertySection label="Notifications" inline="hide">
      {isPending ? (
        <PropertyItem label="Subscribers" pending />
      ) : isError ? (
        <PropertyItem label="Subscribers" muted>
          Unavailable
        </PropertyItem>
      ) : active.length > 0 ? (
        <PropertyItem
          label="Subscribers"
          href={`/status-pages/${pageId}/subscribers`}
        >
          {formatNumber(active.length)}
        </PropertyItem>
      ) : (
        <PropertyItem label="Subscribers" muted>
          No subscribers
        </PropertyItem>
      )}
    </PropertySection>
  );
}
