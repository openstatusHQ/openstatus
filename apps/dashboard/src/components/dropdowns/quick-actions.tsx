"use client";

import { type IconType, Delete } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@openstatus/ui/components/ui/alert-dialog";
import type { Button } from "@openstatus/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@openstatus/ui/components/ui/dropdown-menu";
import type { DropdownMenuContentProps } from "@radix-ui/react-dropdown-menu";
import { isTRPCClientError } from "@trpc/client";
import type * as React from "react";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  QuickActionsConfirmForm,
  QuickActionsContent,
  QuickActionsDeleteAction,
  QuickActionsPlaceholder,
  QuickActionsTrigger,
} from "@/components/content/nav/quick-actions-parts";

const FORM_ID = "form-alert-dialog";

interface QuickActionsProps extends Omit<
  React.ComponentProps<typeof Button>,
  "className"
> {
  align?: DropdownMenuContentProps["align"];
  side?: DropdownMenuContentProps["side"];
  actions?: {
    id: string;
    label: string;
    icon: IconType;
    variant: "default" | "destructive";
    onClick?: () => Promise<void> | void;
  }[];
  deleteAction?: {
    /**
     * The value that must be typed to confirm deletion. Also used in the dialog title.
     * If omitted, no type-to-confirm step is shown.
     */
    confirmationValue?: string;
    description?: React.ReactNode;
    submitAction?: () => Promise<void>;
  };
}

export function QuickActions({
  align = "end",
  side,
  actions,
  deleteAction,
  children,
  ...props
}: QuickActionsProps) {
  const [value, setValue] = useState("");
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const handleDelete = async () => {
    startTransition(async () => {
      if (!deleteAction?.submitAction) return;
      const promise = deleteAction.submitAction();
      toast.promise(promise, {
        loading: "Deleting...",
        success: "Deleted",
        error: (error) => {
          if (isTRPCClientError(error)) {
            return error.message;
          }
          return "Failed to delete";
        },
      });
      try {
        await promise;
      } catch (error) {
        console.error("Failed to delete:", error);
      } finally {
        setOpen(false);
      }
    });
  };

  const handleOpenChange = (newOpen: boolean) => {
    setOpen(newOpen);
    // Reset the input value when dialog state changes
    setValue("");
  };

  // "delete" entries are rendered by deleteAction, never as a plain item
  const items = actions?.filter((item) => item.id !== "delete") ?? [];

  // nothing to offer: no trigger, but keep its footprint so row columns stay aligned
  if (!items.length && !deleteAction) {
    return children ? null : <QuickActionsPlaceholder />;
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild ref={triggerRef}>
          {children ?? <QuickActionsTrigger {...props} />}
        </DropdownMenuTrigger>
        <QuickActionsContent align={align} side={side}>
          {items.map((item) => (
            <DropdownMenuGroup key={item.id}>
              <DropdownMenuItem
                variant={item.variant}
                disabled={!item.onClick}
                onClick={(e) => {
                  e.stopPropagation();
                  item.onClick?.();
                }}
              >
                <Icon icon={item.icon} tone="muted" />
                <Text truncate>{item.label}</Text>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          ))}
          {deleteAction && (
            <>
              {items.length ? <DropdownMenuSeparator /> : null}
              <AlertDialogTrigger asChild>
                <DropdownMenuItem variant="destructive">
                  <Icon icon={Delete} tone="muted" />
                  Delete
                </DropdownMenuItem>
              </AlertDialogTrigger>
            </>
          )}
        </QuickActionsContent>
      </DropdownMenu>
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          // The dialog's own trigger is a menu item that is gone by now, and the
          // menu leaves pointer-events: none on the body; return focus to the
          // menu trigger by hand instead.
          event.preventDefault();
          document.body.style.pointerEvents = "";
          triggerRef.current?.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {deleteAction?.confirmationValue
              ? `Are you sure about deleting \`${deleteAction.confirmationValue}\`?`
              : "Are you sure?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {deleteAction?.description ??
              "This action cannot be undone. This will permanently remove the entry from the database."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {deleteAction?.confirmationValue ? (
          <QuickActionsConfirmForm
            id={FORM_ID}
            confirmationValue={deleteAction.confirmationValue}
            value={value}
            onValueChange={setValue}
          />
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel onClick={(e) => e.stopPropagation()}>
            Cancel
          </AlertDialogCancel>
          <QuickActionsDeleteAction
            disabled={
              (deleteAction?.confirmationValue &&
                value !== deleteAction?.confirmationValue) ||
              isPending
            }
            form={FORM_ID}
            type="submit"
            onClick={(e) => {
              e.preventDefault();
              handleDelete();
            }}
          >
            {isPending ? "Deleting..." : "Delete"}
          </QuickActionsDeleteAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
