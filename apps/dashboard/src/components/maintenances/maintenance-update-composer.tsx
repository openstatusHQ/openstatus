"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import { useState } from "react";
import { toast } from "sonner";

import {
  Composer,
  ComposerActions,
  ComposerDateTimePicker,
  ComposerFooter,
  ComposerLabel,
  ComposerNotifyToggle,
  ComposerPreview,
  ComposerPreviewToggle,
  ComposerSubmit,
  ComposerTextarea,
  useComposerDraft,
} from "@/components/content/detail/composer";
import { TimelineItem } from "@/components/content/detail/timeline";
import { errorMessage } from "@/lib/trpc/error";

import { usePublishMaintenanceUpdate } from "./use-publish-maintenance-update";

type Maintenance = NonNullable<RouterOutputs["maintenance"]["get"]>;

/** Posts a dated note on the maintenance timeline; the newest is the public message. */
export function MaintenanceUpdateComposer({
  maintenance,
  canNotify,
}: {
  maintenance: Maintenance;
  /** Whether the plan includes subscriber notifications. */
  canNotify: boolean;
}) {
  const [message, setMessage] = useComposerDraft(
    `maintenance:${maintenance.id}`,
  );
  const [notifyChecked, setNotifyChecked] = useState(true);
  // null = now, resolved at publish time so an open composer never backdates.
  const [date, setDate] = useState<Date | null>(null);
  // shown while `date` is null; refreshed on reset
  const [now, setNow] = useState(() => new Date());

  const publish = usePublishMaintenanceUpdate(maintenance.id);
  const notify = canNotify && notifyChecked;
  const disabled = publish.isPending || !message.trim();

  function reset() {
    setMessage("");
    setDate(null);
    setNow(new Date());
  }

  async function submit(draft = false) {
    if (disabled) return;
    const promise = publish.publish({
      message: message.trim(),
      date: date ?? new Date(),
      notifySubscribers: notify,
      draft,
    });
    toast.promise(promise, {
      loading: draft ? "Saving..." : "Publishing...",
      success: (state) =>
        state === "draft" ? "Saved as draft" : "Update published",
      error: (error) => errorMessage(error, "Failed to publish"),
    });
    await promise;
    reset();
  }

  return (
    <TimelineItem>
      <Composer>
        <ComposerTextarea
          placeholder="What changed? Customers will read this on the status page."
          value={message}
          disabled={publish.isPending}
          onChange={(e) => setMessage(e.target.value)}
          onSubmit={() => submit().catch(console.error)}
        />
        <ComposerPreview value={message} />
        <ComposerFooter>
          <Stack direction="row" align="center" gap="2" wrap>
            <ComposerLabel>Posted</ComposerLabel>
            <ComposerDateTimePicker
              key={now.getTime()}
              aria-label="Date"
              value={date ?? now}
              onChange={setDate}
              max={new Date()}
            />
          </Stack>
          <ComposerActions>
            <ComposerPreviewToggle />
            <ComposerNotifyToggle
              canNotify={canNotify}
              pressed={notifyChecked}
              onPressedChange={setNotifyChecked}
            />
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => submit(true).catch(console.error)}
            >
              Save as draft
            </Button>
            <ComposerSubmit
              label="Publish update"
              disabled={disabled}
              onClick={() => submit().catch(console.error)}
            />
          </ComposerActions>
        </ComposerFooter>
      </Composer>
    </TimelineItem>
  );
}
