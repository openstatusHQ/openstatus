import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";

import { LoadingIcon } from "@/components/common/loading-icon";
import {
  ConnectQRCode,
  ConnectQRCodeSkeleton,
} from "@/components/content/form/telegram-connect";

export default function TelegramQRCode({
  chatType,
  token,
  isLoading,
  isPolling,
}: {
  chatType: "group" | "private";
  token?: string | undefined;
  isLoading: boolean;
  isPolling?: boolean;
}) {
  const telegramBotUserName = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME;

  //   Grpoup : t.me/<bot_username>?startgroup=<parameter>&admin=<permissions>
  // Private Chat: t.me/<bot_username>?start=<parameter>

  const qrURL =
    chatType === "group"
      ? `https://t.me/${telegramBotUserName}?startgroup=${token}&admin=post_messages`
      : `https://t.me/${telegramBotUserName}?start=${token}`;

  return (
    <Stack align="center" justify="center" gap="2">
      {isLoading ? (
        <ConnectQRCodeSkeleton />
      ) : token ? (
        <ConnectQRCode data={qrURL} />
      ) : null}
      <Text as="div" size="sm" tone="muted">
        <Stack direction="row" align="center" gap="2">
          {isLoading ? (
            "Generating QR Code..."
          ) : isPolling ? (
            <>
              <Icon icon={LoadingIcon} size="3" />
              {chatType === "private"
                ? "Retrieving your account..."
                : "Waiting for group connection..."}
            </>
          ) : chatType === "private" ? (
            "Scan the QR code to connect your account"
          ) : (
            "Scan to add the bot to your group"
          )}
        </Stack>
      </Text>
    </Stack>
  );
}
