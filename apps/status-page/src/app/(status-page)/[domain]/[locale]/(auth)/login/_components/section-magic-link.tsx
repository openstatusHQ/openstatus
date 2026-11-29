"use client";

import { Inbox } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import { useExtracted } from "next-intl";
import { useParams } from "next/navigation";
import { useState } from "react";
import { flushSync } from "react-dom";

import {
  EmptyStateContainer,
  EmptyStateDescription,
  EmptyStateTitle,
} from "../../../../../../../components/content/layout/empty-state";
import { AuthCard } from "../../../../../../../components/content/layout/page-shell";
import {
  SectionDescription,
  SectionHeader,
  SectionTitle,
} from "../../../../../../../components/content/layout/section";
import {
  FormEmail,
  type FormValues,
} from "../../../../../../../components/forms/form-email";
import { generateServerActionPromise } from "../../../../../../../lib/server-actions";
import { signInWithResendAction } from "../actions";

export function SectionMagicLink() {
  const t = useExtracted();
  const { domain } = useParams<{ domain: string }>();
  const [state, setState] = useState<"idle" | "pending" | "success">("idle");

  async function submitAction(values: FormValues) {
    // NOTE: we can improve a bit if we use pathname instead of subdomain/hostname
    // like http://localhost:3000/hello, the redirectTo should be http://localhost:3000/hello
    // this only affects local development if not using chrome and subdomain
    const redirectTo =
      process.env.NODE_ENV === "development"
        ? `http://${window.location.hostname}:${window.location.port}`
        : `https://${window.location.hostname}`;

    const formData = new FormData();
    formData.append("redirectTo", redirectTo);
    formData.append("email", values.email);
    formData.append("domain", domain);

    // we need this because submitAction is called  in a startTransition and we need to update the state immediately
    flushSync(() => setState("pending"));

    try {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await generateServerActionPromise(signInWithResendAction(formData));
      setState("success");
    } catch (error) {
      setState("idle");
      throw error;
    }
  }

  return (
    <AuthCard>
      <SectionHeader>
        <SectionTitle>{t("Authenticate")}</SectionTitle>
        <SectionDescription>
          {t(
            "Enter your email to receive a magic link for accessing the status page. Note: Only emails from approved domains are accepted.",
          )}
        </SectionDescription>
      </SectionHeader>
      {state !== "success" ? (
        <Stack gap="2">
          <FormEmail id="email-form" onSubmit={submitAction} />
          <Button
            type="submit"
            form="email-form"
            disabled={state === "pending"}
          >
            {state === "pending" ? t("Submitting...") : t("Submit")}
          </Button>
        </Stack>
      ) : (
        <SuccessState />
      )}
    </AuthCard>
  );
}

function SuccessState() {
  const t = useExtracted();
  return (
    <EmptyStateContainer>
      <Icon icon={Inbox} />
      <EmptyStateTitle>{t("Check your inbox!")}</EmptyStateTitle>
      <EmptyStateDescription>
        {t("Access the status page by clicking the link in the email.")}
      </EmptyStateDescription>
    </EmptyStateContainer>
  );
}
