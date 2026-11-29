"use client";

import { isBuiltinPlaybookSlug } from "@openstatus/db/src/schema/playbooks/constants";
import { Copy, Edit } from "@openstatus/icons";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { QuickActions } from "@/components/dropdowns/quick-actions";
import { useTRPC } from "@/lib/trpc/client";

export function PlaybookRowActions({
  slug,
  title,
  id,
  edit = true,
}: {
  slug: string;
  title: string;
  /** Left out for a built-in playbook nobody has written yet. */
  id?: number;
  /** Off on the playbook's own page. */
  edit?: boolean;
}) {
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { copy } = useCopyToClipboard();
  const builtin = isBuiltinPlaybookSlug(slug);
  const deleteMutation = useMutation(
    trpc.playbook.delete.mutationOptions({
      onSuccess: async () => {
        // a deleted custom playbook has no page left to stay on
        if (!edit && !builtin) router.push("/agents/playbooks");
        await queryClient.invalidateQueries({
          queryKey: trpc.playbook.pathKey(),
        });
      },
    }),
  );

  const copyAction = (label: string, value: string) => ({
    id: `copy-${label.toLowerCase()}`,
    label: `Copy ${label}`,
    icon: Copy,
    variant: "default" as const,
    onClick: async () => {
      const copied = await copy(value, {
        withToast: `Playbook ${label} copied to clipboard`,
      });
      if (!copied) toast.error(`Failed to copy playbook ${label}`);
    },
  });

  return (
    <QuickActions
      actions={[
        ...(edit
          ? [
              {
                id: "edit",
                label: "Edit",
                icon: Edit,
                variant: "default" as const,
                onClick: () => router.push(`/agents/playbooks/${slug}`),
              },
            ]
          : []),
        ...(id !== undefined
          ? [copyAction("ID", String(id)), copyAction("slug", slug)]
          : []),
      ]}
      deleteAction={
        id !== undefined
          ? {
              confirmationValue: title,
              description: builtin
                ? "The agent stops following this playbook and the editor goes back to the default template. The text stays in the audit log."
                : "The playbook is removed and the agent stops following it. The text stays in the audit log.",
              submitAction: async () => {
                await deleteMutation.mutateAsync({ slug });
              },
            }
          : undefined
      }
    />
  );
}
