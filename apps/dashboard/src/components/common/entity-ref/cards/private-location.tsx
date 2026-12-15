import { useQuery } from "@tanstack/react-query";

import {
  EntityCard,
  EntityCardContent,
  EntityCardRow,
} from "@/components/common/entity-ref/entity-card";
import {
  EntityRefFallback,
  EntityRefHeader,
  RelativeTime,
} from "@/components/common/entity-ref/parts";
import { entityKinds, findById } from "@/data/entity-refs.client";
import { getPrivateLocationState } from "@/lib/private-location-state";
import { useTRPC } from "@/lib/trpc/client";

export function PrivateLocationCard({ id }: { id: number }) {
  const trpc = useTRPC();
  const location = useQuery({
    // Schema max; there is no `get`, so locations past the newest 100 show
    // "not found". Accepted: the settings page itself only lists 50.
    ...trpc.privateLocation.list.queryOptions({ limit: 100 }),
    select: findById(id),
  });

  if (!location.data) {
    return (
      <EntityRefFallback kind="privateLocation" id={id} query={location} />
    );
  }
  const { data } = location;
  const state = getPrivateLocationState(data);

  return (
    <EntityCard>
      <EntityRefHeader
        kind="privateLocation"
        href={entityKinds.privateLocation.href()}
      >
        {data.name}
      </EntityRefHeader>
      <EntityCardContent>
        <EntityCardRow label="Status">{state.label}</EntityCardRow>
        {state.hint ? (
          <EntityCardRow label="Next step">{state.hint}</EntityCardRow>
        ) : null}
        <EntityCardRow label="Monitors">{data.monitors.length}</EntityCardRow>
        <EntityCardRow label="Last seen">
          {data.lastSeenAt ? <RelativeTime date={data.lastSeenAt} /> : "Never"}
        </EntityCardRow>
      </EntityCardContent>
    </EntityCard>
  );
}
