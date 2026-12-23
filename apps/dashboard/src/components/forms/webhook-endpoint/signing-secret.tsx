"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Copy, Hide, Refresh, Show } from "@openstatus/icons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@openstatus/ui/components/ui/alert-dialog";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@openstatus/ui/components/ui/dropdown-menu";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { SECRET_PREFIX } from "@openstatus/webhook";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Code } from "@/components/common/code";
import {
  PropertyItem,
  PropertySection,
} from "@/components/content/detail/properties";
import { PropertyList } from "@/components/content/detail/property-list";
import { previousSecretExpiry } from "@/data/webhooks.client";
import { formatDateTimeShort } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type Endpoint = RouterOutputs["webhookEndpoint"]["get"];

/** The mask at a length that fits a property value. */
export const SIGNING_SECRET_SUMMARY = `${SECRET_PREFIX}${"•".repeat(6)}`;

/** Held above `SigningSecret`, which is mounted more than once at a time. */
export function useSigningSecret(id: number) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { copy: copyToClipboard, isCopied } = useCopyToClipboard();
  const [revealed, setRevealed] = useState(false);
  const [rotateOpen, setRotateOpen] = useState(false);
  // the menu item that opens the dialog is gone when it closes: return to
  // the menu's trigger instead of <body>
  const returnFocus = useRef<HTMLElement | null>(null);
  const secretQuery = trpc.webhookEndpoint.getSecret.queryOptions({ id });
  const { data: secrets } = useQuery({
    ...secretQuery,
    enabled: revealed,
  });
  const rotateMutation = useMutation(
    trpc.webhookEndpoint.rotateSecret.mutationOptions({
      onSuccess: (rotated) => {
        queryClient.setQueryData(secretQuery.queryKey, rotated);
        queryClient.invalidateQueries({
          queryKey: trpc.webhookEndpoint.get.queryKey({ id }),
        });
        queryClient.invalidateQueries({
          queryKey: trpc.webhookEndpoint.list.queryKey(),
        });
      },
    }),
  );

  async function copy() {
    try {
      const { secret } = await queryClient.fetchQuery(secretQuery);
      const copied = await copyToClipboard(secret, {
        withToast: "Copied signing secret to clipboard",
      });
      if (!copied) toast.error("Failed to copy signing secret");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  function rotate() {
    const promise = rotateMutation.mutateAsync({ id });
    toast.promise(promise, {
      loading: "Rotating...",
      success: "Secret rotated",
      error: (error) => errorMessage(error),
    });
    promise.then(() => setRevealed(true)).catch(() => undefined);
  }

  return {
    // Copy fills the cache too: only a reveal puts the secret on the page
    shown: revealed ? secrets?.secret : undefined,
    revealed,
    toggleRevealed: () => setRevealed((value) => !value),
    copy,
    isCopied,
    rotate,
    isRotating: rotateMutation.isPending,
    rotateOpen,
    setRotateOpen,
    openRotate: (item: EventTarget | null) => {
      const menu =
        item instanceof HTMLElement ? item.closest("[role=menu]") : null;
      returnFocus.current = menu
        ? document.querySelector<HTMLElement>(`[aria-controls="${menu.id}"]`)
        : null;
      setRotateOpen(true);
    },
    returnFocus,
  };
}

export type SigningSecretState = ReturnType<typeof useSigningSecret>;

/** A masked secret with Reveal and Copy in its row's menu; `menu` adds items below them. */
export function SigningSecretProperty({
  state,
  summary,
  note,
  menu,
}: {
  state: Pick<
    SigningSecretState,
    "revealed" | "shown" | "toggleRevealed" | "copy"
  >;
  summary: string;
  note?: React.ReactNode;
  menu?: React.ReactNode;
}) {
  return (
    <PropertySection
      label="Signing secret"
      summary={summary}
      inline="hide"
      note={note}
    >
      <PropertyList>
        <PropertyItem
          label="Secret"
          menu={
            <>
              <DropdownMenuItem onSelect={state.toggleRevealed}>
                {state.revealed ? <Hide /> : <Show />}
                {state.revealed ? "Hide" : "Reveal"}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={state.copy}>
                <Copy />
                Copy
              </DropdownMenuItem>
              {menu}
            </>
          }
        >
          {summary}
        </PropertyItem>
      </PropertyList>
      {/* the row truncates: a revealed secret is read in full below it, in
          the standard code well with its own copy button */}
      {state.shown ? <Code wrap>{state.shown}</Code> : null}
    </PropertySection>
  );
}

/** Stateless: state comes from `useSigningSecret`. */
export function SigningSecret({
  state,
  endpoint,
}: {
  state: SigningSecretState;
  endpoint: Endpoint;
}) {
  const previousUntil = previousSecretExpiry(endpoint);
  return (
    <SigningSecretProperty
      state={state}
      summary={SIGNING_SECRET_SUMMARY}
      note={
        previousUntil
          ? `The previous secret also signs requests until ${formatDateTimeShort(previousUntil)}.`
          : undefined
      }
      menu={
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={(event) => state.openRotate(event.currentTarget)}
          >
            <Refresh />
            Rotate…
          </DropdownMenuItem>
        </>
      }
    />
  );
}

/** Rendered once, outside every render of `SigningSecret`. */
export function RotateSigningSecretDialog({
  state,
}: {
  state: SigningSecretState;
}) {
  return (
    <AlertDialog open={state.rotateOpen} onOpenChange={state.setRotateOpen}>
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          const target = state.returnFocus.current;
          if (!target?.isConnected) return;
          event.preventDefault();
          target.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Rotate the signing secret?</AlertDialogTitle>
          <AlertDialogDescription>
            A new secret is generated. For the next 24 hours every request is
            signed with both the new and the current secret, so you can deploy
            the new one without dropping events. After that, only the new secret
            signs.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={state.isRotating} onClick={state.rotate}>
            Rotate
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
