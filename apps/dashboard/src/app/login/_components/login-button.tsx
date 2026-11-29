"use client";

import { useEffect, useState } from "react";

import {
  AuthPanelButton,
  AuthPanelButtonBadge,
} from "@/components/content/layout/auth-panel";

export const STORAGE_KEY = "openstatus:last-login-provider";

type Provider = "github" | "google" | "oidc" | "sso" | "email";

export function LoginButton({
  provider,
  children,
  onClick,
  variant = "secondary",
  ...props
}: {
  provider: Provider;
} & Omit<React.ComponentProps<typeof AuthPanelButton>, "className">) {
  const [isLastUsed, setIsLastUsed] = useState(false);

  useEffect(() => {
    const lastUsed = localStorage.getItem(STORAGE_KEY);
    setIsLastUsed(lastUsed === provider);
  }, [provider]);

  return (
    <AuthPanelButton
      variant={variant}
      onClick={(e) => {
        localStorage.setItem(STORAGE_KEY, provider);
        onClick?.(e);
      }}
      {...props}
    >
      {children}
      {isLastUsed ? (
        <AuthPanelButtonBadge>Last used</AuthPanelButtonBadge>
      ) : null}
    </AuthPanelButton>
  );
}
