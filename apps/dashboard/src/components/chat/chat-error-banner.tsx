import { ChatBanner } from "@/components/content/chat/chat";
import { formatTime } from "@/lib/formatter";

type Props = {
  error: Error;
};

const RATE_LIMIT_RESET_RE = /Reset at (\d{4}-\d{2}-\d{2}T[\d:.]+Z)/;

export function ChatErrorBanner({ error }: Props) {
  const message = error.message ?? "";
  const isRateLimit = /Rate limit/i.test(message);
  return (
    <ChatBanner>
      {isRateLimit
        ? `You've hit the daily message cap${formatResetSuffix(message)}.`
        : "The assistant encountered an error. Try again."}
    </ChatBanner>
  );
}

function formatResetSuffix(message: string): string {
  const match = message.match(RATE_LIMIT_RESET_RE);
  if (!match) return "";
  const resetAt = new Date(match[1]);
  if (Number.isNaN(resetAt.getTime())) return "";
  const time = formatTime(resetAt);
  return ` — try again at ${time}`;
}
