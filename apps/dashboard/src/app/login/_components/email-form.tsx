"use client";

import { Email } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import { Input } from "@openstatus/ui/components/ui/input";
import { useActionState, useEffect, useState } from "react";

import {
  AuthPanelButton,
  AuthPanelDivider,
  AuthPanelForm,
} from "@/components/content/layout/auth-panel";
import {
  EmptyStateContainer,
  EmptyStateDescription,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";

import { type EmailFormState, continueWithEmail } from "./actions";
import { LoginButton, STORAGE_KEY } from "./login-button";
import { RedirectToInput } from "./redirect-to-input";

const initialState: EmailFormState = {};

type Mode = "closed" | "sso" | "email";

/**
 * One form, two doors: "Continue with SSO" sits with the OAuth buttons, the
 * magic link hides behind a text link so OAuth stays the obvious path. Both
 * submit the same action, which routes verified SSO domains server-side.
 * Reopens by itself for returning email/SSO users. The OAuth forms come in as
 * children so the "check your inbox" state can replace the whole list.
 */
export function EmailForm({
  redirectTo,
  sso,
  children,
}: {
  redirectTo?: string;
  sso: boolean;
  children?: React.ReactNode;
}) {
  const [state, formAction, isPending] = useActionState(
    continueWithEmail,
    initialState,
  );
  const [mode, setMode] = useState<Mode>("closed");
  // The action state outlives a mode switch; an error from the email form
  // must not show up, or mark the input invalid, on the SSO form.
  const [staleState, setStaleState] = useState<EmailFormState | null>(null);
  const error = state === staleState ? undefined : state.error;
  const switchMode = (next: Mode) => {
    setStaleState(state);
    setMode(next);
  };

  useEffect(() => {
    const last = localStorage.getItem(STORAGE_KEY);
    if (last === "email") setMode("email");
    if (last === "sso" && sso) setMode("sso");
  }, [sso]);

  if (state.sent) {
    return (
      <EmptyStateContainer>
        <Icon icon={Email} size="5" tone="muted" />
        <EmptyStateTitle>Check your inbox</EmptyStateTitle>
        <EmptyStateDescription wrap="pretty">
          We sent you a sign-in link. It is valid for 24 hours and works once.
        </EmptyStateDescription>
      </EmptyStateContainer>
    );
  }

  const form = (
    <AuthPanelForm action={formAction}>
      <RedirectToInput redirectTo={redirectTo} />
      <Input
        name="email"
        type="email"
        required
        autoFocus
        autoComplete="email"
        placeholder={
          mode === "sso" ? "you@company.com" : "gilfoyle@piedpiper.dev"
        }
        aria-label={mode === "sso" ? "Work email" : "Email"}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "email-error" : undefined}
      />
      {error ? (
        <Text as="p" id="email-error" role="alert" tone="destructive" size="xs">
          {error}
        </Text>
      ) : null}
      <LoginButton
        type="submit"
        provider={mode === "sso" ? "sso" : "email"}
        disabled={isPending}
      >
        {mode === "sso"
          ? isPending
            ? "Redirecting…"
            : "Continue with SSO"
          : isPending
            ? "Continuing…"
            : "Continue with email"}
      </LoginButton>
    </AuthPanelForm>
  );

  return (
    <>
      {children}
      {sso ? (
        mode === "sso" ? (
          form
        ) : (
          <AuthPanelButton
            type="button"
            variant="secondary"
            onClick={() => switchMode("sso")}
          >
            Continue with SSO
          </AuthPanelButton>
        )
      ) : null}
      <AuthPanelDivider>or</AuthPanelDivider>
      {mode === "email" ? (
        form
      ) : (
        <AuthPanelButton
          type="button"
          variant="ghost"
          muted
          onClick={() => switchMode("email")}
        >
          Continue with email
        </AuthPanelButton>
      )}
    </>
  );
}
