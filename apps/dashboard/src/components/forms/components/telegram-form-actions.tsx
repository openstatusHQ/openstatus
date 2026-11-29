"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import { useMutation } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import { useTransition } from "react";
import type { UseFormReturn } from "react-hook-form";
import { toast } from "sonner";

import type { FormValues } from "@/components/forms/notifications/form-telegram";
import { useTRPC } from "@/lib/trpc/client";

interface TelegramFormActionsProps {
  form: UseFormReturn<FormValues>;
  isPending: boolean;
}

export function TelegramFormActions({
  form,
  isPending,
}: TelegramFormActionsProps) {
  const [_, startTransition] = useTransition();
  const trpc = useTRPC();
  const sendTestMutation = useMutation(
    trpc.notification.sendTest.mutationOptions(),
  );

  function testAction() {
    if (isPending) return;

    // Validate chat ID before sending test
    const chatId = form.getValues("data.chatId");
    if (!chatId || chatId.trim() === "") {
      toast.error("Please enter a chat ID before sending test");
      return;
    }

    startTransition(async () => {
      try {
        const provider = form.getValues("provider");
        const data = form.getValues("data");
        const promise = sendTestMutation.mutateAsync({
          provider,
          data: {
            telegram: { chatId: data.chatId },
          },
        });
        toast.promise(promise, {
          loading: "Sending test...",
          success: "Test sent",
          error: (error) => {
            if (isTRPCClientError(error)) {
              return error.message;
            }
            if (error instanceof Error) {
              return error.message;
            }
            return "Failed to send test";
          },
        });
        await promise;
      } catch (error) {
        console.error(error);
      }
    });
  }

  return (
    <Stack direction="row">
      <Button
        variant="outline"
        size="sm"
        type="button"
        onClick={testAction}
        disabled={isPending}
      >
        Send Test
      </Button>
    </Stack>
  );
}
