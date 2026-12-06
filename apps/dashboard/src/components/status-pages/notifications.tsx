"use client";

import { useQuery } from "@tanstack/react-query";

import { Link } from "@/components/common/link/link";
import { TableCellEmpty } from "@/components/common/table-cell/empty";
import {
  Property,
  PropertyLabel,
  PropertyList,
  PropertySkeleton,
  PropertyValue,
} from "@/components/content/detail/property-list";
import { useTRPC } from "@/lib/trpc/client";

/** Who gets told when something is published on the page. */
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
    <PropertyList>
      <Property>
        <PropertyLabel>Subscribers</PropertyLabel>
        <PropertyValue>
          {isPending ? (
            <PropertySkeleton />
          ) : isError ? (
            <TableCellEmpty>Unavailable</TableCellEmpty>
          ) : active.length > 0 ? (
            <Link href={`/status-pages/${pageId}/subscribers`} weight="normal">
              {active.length.toLocaleString()}
            </Link>
          ) : (
            <TableCellEmpty>No subscribers</TableCellEmpty>
          )}
        </PropertyValue>
      </Property>
    </PropertyList>
  );
}
