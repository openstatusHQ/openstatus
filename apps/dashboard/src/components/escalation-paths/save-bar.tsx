import { Button } from "@openstatus/ui/components/ui/button";

import { FlowBar, FlowBarText } from "@/components/content/flow/flow";

/** Discard and Save for a draft, over the canvas it belongs to. */
export function SaveBar({
  errors,
  saving,
  onDiscard,
  onSave,
}: {
  /** Errors that block the save. */
  errors: number;
  saving: boolean;
  onDiscard: () => void;
  onSave: () => void;
}) {
  return (
    <FlowBar aria-label="Unsaved changes">
      <FlowBarText tone={errors > 0 ? "destructive" : "muted"}>
        {errors === 0
          ? "Unsaved changes"
          : errors === 1
            ? "Fix 1 issue to save"
            : `Fix ${errors} issues to save`}
      </FlowBarText>
      <Button variant="ghost" size="sm" disabled={saving} onClick={onDiscard}>
        Discard
      </Button>
      <Button size="sm" disabled={errors > 0 || saving} onClick={onSave}>
        Save
      </Button>
    </FlowBar>
  );
}
