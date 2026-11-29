"use client";

import { Tabs, TabsContent } from "@openstatus/ui/components/ui/tabs";
import type { UseFormReturn } from "react-hook-form";

import {
  TabsListFull,
  TabsTriggerFill,
} from "@/components/content/form/telegram-connect";
import type { FormValues } from "@/components/forms/notifications/form-telegram";
import { useTelegramConnection } from "@/hooks/use-telegram-connection";

import { TelegramManualInput } from "./telegram-manual-input";
import { TelegramQRConnection } from "./telegram-qr-connection";

interface TelegramConnectionFlowProps {
  form: UseFormReturn<FormValues>;
  mode: "qr" | "manual" | null;
  onModeChange: (mode: "qr" | "manual" | null) => void;
}

export function TelegramConnectionFlow({
  form,
  mode,
  onModeChange,
}: TelegramConnectionFlowProps) {
  const {
    tokenData,
    isTokenLoading,
    flowStep,
    privateChatId,
    userName,
    groupTitle,
    isPolling,
    resetConnection,
    confirmPrivateChat,
  } = useTelegramConnection({ form, mode });

  // Check build-time env var for deployment type
  const isSelfHosted = process.env.NEXT_PUBLIC_SELF_HOST === "true";
  const redisAvailable = tokenData?.redisAvailable === true;

  // Biased loading behavior:
  // - Self-hosted: Hide QR during loading (conservative, prevents flash)
  // - Cloud: Show QR during loading (optimistic, better UX)
  // After loading: always check actual redisAvailable value
  if (
    (isSelfHosted && isTokenLoading) ||
    (!isTokenLoading && !redisAvailable)
  ) {
    return <TelegramManualInput form={form} />;
  }

  return (
    <Tabs
      value={mode ?? "qr"}
      onValueChange={(v) => onModeChange(v as "qr" | "manual")}
    >
      <TabsListFull>
        <TabsTriggerFill value="qr">Connect with QR</TabsTriggerFill>
        <TabsTriggerFill value="manual">Enter ChatID manually</TabsTriggerFill>
      </TabsListFull>
      <TabsContent value="qr">
        <TelegramQRConnection
          form={form}
          token={tokenData?.token ?? undefined}
          isLoading={isTokenLoading}
          isPolling={isPolling}
          flowStep={flowStep}
          privateChatId={privateChatId}
          userName={userName}
          groupTitle={groupTitle}
          onReset={resetConnection}
          onConfirmPrivateChat={confirmPrivateChat}
        />
      </TabsContent>
      <TabsContent value="manual">
        <TelegramManualInput form={form} />
      </TabsContent>
    </Tabs>
  );
}
