"use client";

import { Maintenance } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import {
  EventGroup,
  EventGroupCount,
  EventGroupHeader,
  EventGroupTitle,
} from "@/components/content/detail/event-group";
import {
  EventList,
  EventListMore,
} from "@/components/content/detail/event-list";
import {
  EmptyStateActions,
  EmptyStateContainer,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionHeaderRow,
  SectionTitle,
  SectionHeaderActions,
} from "@/components/content/layout/section";
import { FormSheetMaintenanceWindow } from "@/components/forms/maintenance-window/sheet";
import { MaintenanceWindowRow } from "@/components/maintenance-windows/maintenance-window-row";
import { useMaintenanceTick } from "@/components/maintenances/use-maintenance-status";
import { getMaintenanceStatus } from "@/data/overview-events.client";
import { usePaged } from "@/hooks/use-paged";
import { useTRPC } from "@/lib/trpc/client";

export function Client() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [openCreate, setOpenCreate] = useState(false);
  const { data: windows } = useQuery(
    trpc.maintenanceWindow.list.queryOptions(),
  );
  const { data: monitors } = useQuery(trpc.monitor.list.queryOptions());
  const createMutation = useMutation(
    trpc.maintenanceWindow.create.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: trpc.maintenanceWindow.list.queryKey(),
        });
        // each monitor carries its maintenance state
        queryClient.invalidateQueries({ queryKey: trpc.monitor.pathKey() });
      },
    }),
  );

  const boundary = useMaintenanceTick(windows ?? []);
  // a window starting or ending changes the maintenance state of its monitors
  useEffect(() => {
    if (boundary === 0) return;
    void queryClient.invalidateQueries({ queryKey: trpc.monitor.pathKey() });
  }, [boundary, queryClient, trpc]);
  const now = new Date();
  const current = (windows ?? [])
    .filter((w) => getMaintenanceStatus(w, now) !== "completed")
    .sort((a, b) => a.from.getTime() - b.from.getTime());
  const past = (windows ?? []).filter(
    (w) => getMaintenanceStatus(w, now) === "completed",
  );
  const paged = usePaged(past);

  if (!windows || !monitors) return null;

  const options = monitors.map((m) => ({
    id: m.id,
    name: m.name,
    url: m.url,
    tags: m.tags,
    active: m.active,
    status: m.status,
    maintenance: m.maintenance,
  }));

  return (
    <SectionGroup>
      <Section id="maintenance-windows">
        <SectionHeaderRow>
          <SectionHeader>
            <SectionTitle>Maintenance windows</SectionTitle>
            <SectionDescription>
              What checks and alerts do while you work on a monitor. Internal
              only: nothing here shows on a status page.
            </SectionDescription>
          </SectionHeader>
          <SectionHeaderActions>
            <FormSheetMaintenanceWindow
              open={openCreate}
              onOpenChange={setOpenCreate}
              monitors={options}
              onSubmit={async (values) => {
                await createMutation.mutateAsync(values);
              }}
            >
              <Button data-section="action" size="sm">
                Create maintenance window
              </Button>
            </FormSheetMaintenanceWindow>
          </SectionHeaderActions>
        </SectionHeaderRow>
        {windows.length === 0 ? (
          <EmptyStateContainer>
            <EmptyStateMedia>
              <Maintenance />
            </EmptyStateMedia>
            <EmptyStateTitle>No maintenance windows</EmptyStateTitle>
            <EmptyStateDescription>
              Pause checks during planned work, or keep checking without status
              changes and alerts.
            </EmptyStateDescription>
            <EmptyStateActions>
              <Button size="sm" onClick={() => setOpenCreate(true)}>
                Create maintenance window
              </Button>
            </EmptyStateActions>
          </EmptyStateContainer>
        ) : (
          <Stack gap="6">
            <EventGroup>
              <EventGroupHeader>
                <EventGroupTitle>
                  Active and scheduled
                  <EventGroupCount>{current.length}</EventGroupCount>
                </EventGroupTitle>
              </EventGroupHeader>
              <EventList>
                {current.map((w) => (
                  <MaintenanceWindowRow
                    key={w.id}
                    window={w}
                    monitors={options}
                  />
                ))}
              </EventList>
            </EventGroup>
            <EventGroup>
              <EventGroupHeader>
                <EventGroupTitle>
                  Past
                  <EventGroupCount>{past.length}</EventGroupCount>
                </EventGroupTitle>
              </EventGroupHeader>
              <EventList>
                {paged.visible.map((w) => (
                  <MaintenanceWindowRow
                    key={w.id}
                    window={w}
                    monitors={options}
                  />
                ))}
                {paged.hasMore ? (
                  <EventListMore onClick={paged.showMore}>
                    Show older
                  </EventListMore>
                ) : null}
              </EventList>
            </EventGroup>
          </Stack>
        )}
      </Section>
    </SectionGroup>
  );
}
