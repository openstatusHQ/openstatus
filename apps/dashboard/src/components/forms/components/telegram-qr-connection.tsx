import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { Label } from "@openstatus/ui/components/ui/label";
import type { UseFormReturn } from "react-hook-form";

import { FormSuccessMessage } from "@/components/content/form/parts";
import { ReadOnlyInput } from "@/components/content/form/telegram-connect";
import type { FormValues } from "@/components/forms/notifications/form-telegram";

import { TelegramManualInput } from "./telegram-manual-input";
import TelegramQRCode from "./telegram-qrcode";

interface TelegramQRConnectionProps {
  form: UseFormReturn<FormValues>;
  token?: string;
  isLoading: boolean;
  isPolling?: boolean;
  flowStep: "private" | "group";
  privateChatId: string | null;
  userName?: string | null;
  groupTitle?: string | null;
  onReset?: () => void;
  onConfirmPrivateChat?: () => void;
}

export function TelegramQRConnection({
  form,
  token,
  isLoading,
  isPolling,
  flowStep,
  privateChatId,
  userName,
  groupTitle,
  onReset,
  onConfirmPrivateChat,
}: TelegramQRConnectionProps) {
  const chatId = form.watch("data.chatId");
  const isGroup = !!groupTitle;

  // When we have a chat ID (group or private), show the manual input with connection info
  if (chatId) {
    const successMsg = isGroup
      ? `Connected to ${groupTitle}`
      : `Connected to ${userName || "Unknown"}'s private chat`;
    return (
      <Stack gap="2">
        <TelegramManualInput
          form={form}
          successMsg={successMsg}
          showDescription={false}
        />
        <Button type="button" variant="outline" size="sm" onClick={onReset}>
          {isGroup ? "Reset Group ID" : "Add Group"}
        </Button>
      </Stack>
    );
  }

  // When we have a private chat ID, show read-only info with second QR code
  if (privateChatId && flowStep === "group") {
    return (
      <Stack gap="2">
        {/* Show read-only private chat info */}
        <Stack gap="2">
          <Label>Private Chat ID</Label>
          <ReadOnlyInput value={privateChatId} />
          {userName && (
            <FormSuccessMessage>
              {`Connected to: ${userName}`}
            </FormSuccessMessage>
          )}
        </Stack>

        {/* Show second QR code for group connection */}
        <Text as="div" size="sm" tone="muted">
          Step 2 of 2: Add bot to your group
        </Text>
        <TelegramQRCode
          chatType="group"
          token={token}
          isLoading={isLoading}
          isPolling={isPolling}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onConfirmPrivateChat}
        >
          Use private chat only
        </Button>
      </Stack>
    );
  }

  // Initial state: show first QR code for private chat connection
  return (
    <Stack gap="2">
      <Text as="div" size="sm" tone="muted">
        Step 1 of 2: Connect your Telegram account
      </Text>
      <TelegramQRCode
        chatType="private"
        token={token}
        isLoading={isLoading}
        isPolling={isPolling}
      />
    </Stack>
  );
}
