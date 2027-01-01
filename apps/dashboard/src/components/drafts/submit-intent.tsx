import { Button } from "@openstatus/ui/components/ui/button";
import type { BaseSyntheticEvent } from "react";

export type SubmitIntent = { draft: boolean };

const INTENT_DRAFT = "draft";

/**
 * Which submit button sent the form. Read from the event, so a submit that
 * validation stopped leaves nothing behind, and Enter in a field publishes.
 */
export function submitIntent(event?: BaseSyntheticEvent): SubmitIntent {
  const native: unknown = event?.nativeEvent;
  const submitter =
    native instanceof SubmitEvent ? native.submitter : undefined;
  return {
    draft:
      submitter instanceof HTMLButtonElement &&
      submitter.value === INTENT_DRAFT,
  };
}

/** The secondary submit of a create form: stores the form for review. */
export function SaveAsDraftButton({
  form,
  disabled,
}: {
  /** id of the form this button submits */
  form: string;
  disabled?: boolean;
}) {
  return (
    <Button
      type="submit"
      variant="outline"
      form={form}
      value={INTENT_DRAFT}
      disabled={disabled}
    >
      Save as draft
    </Button>
  );
}
