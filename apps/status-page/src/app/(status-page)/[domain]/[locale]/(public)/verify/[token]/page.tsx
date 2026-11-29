"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { useMutation } from "@tanstack/react-query";
import { useExtracted } from "next-intl";
import { useParams } from "next/navigation";
import { useEffect } from "react";

import {
  StatusBlankContainer,
  StatusBlankContent,
  StatusBlankLink,
} from "../../../../../../../components/content/status/blank";
import { StatusBlankResultTitle } from "../../../../../../../components/content/status/blocks";
import { useTRPC } from "../../../../../../../lib/trpc/client";

export default function VerifyPage() {
  const t = useExtracted();
  const trpc = useTRPC();
  const { token, domain } = useParams<{ token: string; domain: string }>();
  const verifyEmailMutation = useMutation(
    trpc.statusPage.verifyEmail.mutationOptions({}),
  );

  useEffect(() => {
    verifyEmailMutation.mutate({ slug: domain, token });
  }, [domain, token]);

  const title = verifyEmailMutation.isSuccess
    ? t("All set to receive updates to {email}!", {
        email: verifyEmailMutation.data?.email ?? "",
      })
    : verifyEmailMutation.isError
      ? verifyEmailMutation.error?.message || t("Something went wrong")
      : t("Hang tight - we're confirming your subscription");

  return (
    <StatusBlankContainer>
      <StatusBlankContent>
        <StatusBlankResultTitle
          tone={
            verifyEmailMutation.isSuccess
              ? "success"
              : verifyEmailMutation.isError
                ? "destructive"
                : undefined
          }
        >
          {title}
        </StatusBlankResultTitle>
        <Stack direction="row" justify="center" gap="2">
          <StatusBlankLink
            href="/"
            disabled={
              verifyEmailMutation.isPending || !verifyEmailMutation.data
            }
          >
            {t("Go back")}
          </StatusBlankLink>
          {verifyEmailMutation.isSuccess && (
            <StatusBlankLink
              href={`/manage/${token}`}
              disabled={
                verifyEmailMutation.isPending || !verifyEmailMutation.data
              }
            >
              {t("Manage")}
            </StatusBlankLink>
          )}
        </Stack>
      </StatusBlankContent>
    </StatusBlankContainer>
  );
}
