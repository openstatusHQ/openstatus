import {
  playbookContentSchema,
  playbookDescriptionSchema,
  playbookSlugSchema,
  playbookTitleSchema,
  playbookVariablesSchema,
} from "@openstatus/db/src/schema/playbooks/validation";
import { z } from "zod";

const playbookRef = {
  // Any string: a slug that cannot exist reads as missing, not as a validation error.
  slug: z.string().min(1).optional(),
  id: z.number().int().positive().optional(),
};

function hasOneRef(input: { slug?: string; id?: number }): boolean {
  return (input.slug === undefined) !== (input.id === undefined);
}

const ONE_REF = { message: "Pass either a slug or an id." };

export const GetPlaybookInput = z
  .object(playbookRef)
  .refine(hasOneRef, ONE_REF);
export type GetPlaybookInput = z.infer<typeof GetPlaybookInput>;

export const DeletePlaybookInput = GetPlaybookInput;
export type DeletePlaybookInput = z.infer<typeof DeletePlaybookInput>;

export const CreatePlaybookInput = z.object({
  slug: playbookSlugSchema,
  title: playbookTitleSchema,
  description: playbookDescriptionSchema,
  content: playbookContentSchema,
  /** Values for the `{{name}}` variables in `content`; others are dropped. */
  variables: playbookVariablesSchema.optional(),
});
export type CreatePlaybookInput = z.infer<typeof CreatePlaybookInput>;

export const UpdatePlaybookInput = CreatePlaybookInput.extend({
  ...playbookRef,
  slug: playbookSlugSchema.optional(),
  /** Omitted keeps the stored title, or the default on a built-in slug's first write. */
  title: playbookTitleSchema.optional(),
  /** Omitted keeps the stored description, or the default on a built-in slug's first write. */
  description: playbookDescriptionSchema.optional(),
}).refine(hasOneRef, ONE_REF);
export type UpdatePlaybookInput = z.infer<typeof UpdatePlaybookInput>;
