export type EmailProvider = "resend" | "mailkite";

export interface EmailError {
  name: string;
  message: string;
  statusCode?: number | null;
}

export interface EmailSendResult {
  data: { id: string; status?: string } | null;
  error: EmailError | null;
}

export interface EmailBatchResult {
  data: { data: Array<{ id: string; status?: string }> } | null;
  error: EmailError | null;
}
