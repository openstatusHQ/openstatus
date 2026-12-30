"use client";

import { Check, Copy } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Button } from "@openstatus/ui/components/ui/button";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { z } from "zod";

import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardTitle,
} from "@/components/content/form/card";
import { FormFooterAction } from "@/components/content/form/fields";
import { FormDialogSupportContact } from "@/components/forms/support-contact/dialog";

const schema = z.object({
  slug: z.string().min(1),
});

type FormValues = z.infer<typeof schema>;

export function FormSlug({ defaultValues }: { defaultValues?: FormValues }) {
  const { copy, isCopied } = useCopyToClipboard();
  console.log({ defaultValues, schema });

  return (
    <FormCard id="workspace-slug">
      <FormCardHeader>
        <FormCardTitle>Slug</FormCardTitle>
        <FormCardDescription>
          The unique slug for your workspace.
        </FormCardDescription>
      </FormCardHeader>
      <FormCardContent>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            copy(defaultValues?.slug ?? "unknown slug", {
              successMessage: "Copied slug to clipboard",
            })
          }
        >
          {defaultValues?.slug ?? "unknown slug"}
          {isCopied ? (
            <Icon icon={Check} tone="muted" />
          ) : (
            <Icon icon={Copy} tone="muted" />
          )}
        </Button>
      </FormCardContent>
      <FormCardFooter justify="start">
        <FormCardFooterInfo>
          Used when interacting with the API or for help on Discord.{" "}
          <FormDialogSupportContact>
            <FormFooterAction>Let us know</FormFooterAction>
          </FormDialogSupportContact>{" "}
          if you&apos;d like to change it.
        </FormCardFooterInfo>
      </FormCardFooter>
    </FormCard>
  );
}
