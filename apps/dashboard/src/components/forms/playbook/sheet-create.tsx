"use client";

import {
  isBuiltinPlaybookSlug,
  PLAYBOOK_MAX_CUSTOM,
} from "@openstatus/db/src/schema/playbooks/constants";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { FormSheetPlaybook } from "@/components/forms/playbook/sheet";
import { useTRPC } from "@/lib/trpc/client";

/**
 * Create sheet with the mutation attached; opens the new playbook's page.
 * `children` is the trigger.
 */
export function FormSheetPlaybookCreate({
  children,
  open,
  onOpenChange,
}: {
  children?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: playbooks, isPending } = useQuery(
    trpc.playbook.list.queryOptions(),
  );
  const createMutation = useMutation(
    trpc.playbook.create.mutationOptions({
      onSuccess: async (playbook) => {
        await queryClient.invalidateQueries({
          queryKey: trpc.playbook.pathKey(),
        });
        if (playbook) router.push(`/agents/playbooks/${playbook.slug}`);
      },
    }),
  );
  const takenSlugs = (playbooks ?? [])
    .map((p) => p.slug)
    .filter((slug) => !isBuiltinPlaybookSlug(slug));

  return (
    <FormSheetPlaybook
      open={open}
      onOpenChange={onOpenChange}
      takenSlugs={takenSlugs}
      isPending={isPending}
      limitReached={takenSlugs.length >= PLAYBOOK_MAX_CUSTOM}
      onSubmit={async (values) => {
        await createMutation.mutateAsync({
          ...values,
          // a playbook cannot be empty; the text is written on its page
          content: `# ${values.title}`,
        });
      }}
    >
      {children}
    </FormSheetPlaybook>
  );
}
