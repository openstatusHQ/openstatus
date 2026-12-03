"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

export function SentryUser({ userId }: { userId?: string }) {
  useEffect(() => {
    Sentry.setUser(userId ? { id: userId } : null);
  }, [userId]);
  return null;
}
