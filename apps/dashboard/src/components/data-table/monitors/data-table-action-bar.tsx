"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Success, Delete as DeleteIcon } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { AlertDialogDescription } from "@openstatus/ui/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@openstatus/ui/components/ui/select";
import { SelectTrigger } from "@radix-ui/react-select";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Table } from "@tanstack/react-table";
import { isTRPCClientError } from "@trpc/client";
import * as React from "react";
import { toast } from "sonner";

import {
  FormAlertDialogAction,
  FormAlertDialogCancel,
  FormAlertDialogConfirmInput,
  FormAlertDialogContent,
  FormAlertDialogFooter,
  FormAlertDialogHeader,
  FormAlertDialogRoot,
  FormAlertDialogTitle,
  FormAlertDialogTrigger,
} from "@/components/content/form/alert-dialog";
import {
  DataTableActionBar,
  DataTableActionBarAction,
  DataTableActionBarSelection,
  DataTableActionBarSeparator,
} from "@/components/ui/data-table/data-table-action-bar";
import { useTRPC } from "@/lib/trpc/client";

type Monitor = RouterOutputs["monitor"]["list"][number];

const ACTIVE = [
  { label: "active", value: true },
  { label: "inactive", value: false },
];

interface MonitorDataTableActionBarProps {
  table: Table<Monitor>;
}

export function MonitorDataTableActionBar({
  table,
}: MonitorDataTableActionBarProps) {
  const rows = table.getFilteredSelectedRowModel().rows;
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const deleteMonitorsMutation = useMutation(
    trpc.monitor.deleteMonitors.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: trpc.monitor.list.queryKey(),
        });
        queryClient.invalidateQueries({
          queryKey: trpc.workspace.usage.queryKey(),
        });
        // Clear selection once deletion succeeds
        table.toggleAllRowsSelected(false);
      },
    }),
  );

  const updateMonitorsMutation = useMutation(
    trpc.monitor.updateMonitors.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: trpc.monitor.list.queryKey(),
        });
      },
    }),
  );

  const confirmationValue = React.useMemo(
    () => rows.map((row) => row.original.name).join(", "),
    [rows],
  );

  return (
    <DataTableActionBar table={table} visible={rows.length > 0}>
      <DataTableActionBarSelection table={table} />
      <DataTableActionBarSeparator />
      <Stack direction="row" align="center" gap="1.5">
        <Select
          onValueChange={(v) => {
            toast.promise(
              updateMonitorsMutation.mutateAsync({
                ids: rows.map((row) => row.original.id),
                active: v === "active",
              }),
              {
                loading: "Updating...",
                success: "Updated",
                error: (error) => {
                  if (isTRPCClientError(error)) {
                    return error.message;
                  }
                  return "Failed to update";
                },
              },
            );
          }}
        >
          <SelectTrigger asChild>
            <DataTableActionBarAction size="icon" tooltip="Update status">
              <Success />
            </DataTableActionBarAction>
          </SelectTrigger>
          <SelectContent align="center">
            <SelectGroup>
              {ACTIVE.map((status) => (
                <SelectItem key={status.label} value={status.label}>
                  <Text transform="capitalize">{status.label}</Text>
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <FormAlertDialogRoot
          confirmationValue={confirmationValue}
          submitAction={async () => {
            await deleteMonitorsMutation.mutateAsync({
              ids: rows.map((row) => row.original.id),
            });
          }}
        >
          <FormAlertDialogTrigger asChild>
            <DataTableActionBarAction
              size="icon"
              tooltip="Delete monitors"
              isPending={deleteMonitorsMutation.isPending}
            >
              <DeleteIcon />
            </DataTableActionBarAction>
          </FormAlertDialogTrigger>
          <FormAlertDialogContent
            onCloseAutoFocus={(event) => {
              // Work-around: body becomes unclickable after closing the dialog
              event.preventDefault();
              document.body.style.pointerEvents = "";
            }}
          >
            <FormAlertDialogHeader>
              <FormAlertDialogTitle>
                Delete {rows.length} monitor{rows.length > 1 ? "s" : ""}?
              </FormAlertDialogTitle>
              <AlertDialogDescription>
                This action cannot be undone. This will permanently remove the
                selected monitor(s) from the database.
              </AlertDialogDescription>
            </FormAlertDialogHeader>
            <FormAlertDialogConfirmInput />
            <FormAlertDialogFooter>
              <FormAlertDialogCancel onClick={(e) => e.stopPropagation()} />
              <FormAlertDialogAction
                pendingLabel="Deleting..."
                variant="destructive"
              >
                Delete
              </FormAlertDialogAction>
            </FormAlertDialogFooter>
          </FormAlertDialogContent>
        </FormAlertDialogRoot>
      </Stack>
    </DataTableActionBar>
  );
}
