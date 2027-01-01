"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@openstatus/ui/components/ui/alert-dialog";
import { Button } from "@openstatus/ui/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { Note, NoteButton } from "@/components/common/note/note";
import { HoverCardTimestamp } from "@/components/common/overlay/hover-card-timestamp";
import { StatusDot } from "@/components/common/status/dot";
import {
  Composer,
  ComposerActions,
  ComposerFooter,
  ComposerNote,
  ComposerNotifyToggle,
  ComposerPreview,
  ComposerPreviewToggle,
  ComposerTextarea,
} from "@/components/content/detail/composer";
import {
  DetailDescription,
  DetailHeader,
  DetailInput,
  DetailMain,
  DetailTitle,
  DetailTitleRow,
} from "@/components/content/detail/detail";
import {
  PropertiesInline,
  PropertiesPanel,
  PropertyItem,
  PropertySection,
} from "@/components/content/detail/properties";
import { AppPanel } from "@/components/content/layout/app-panel";
import { SectionGroup } from "@/components/content/layout/section";
import { useDraftActions } from "@/components/drafts/use-draft-actions";
import {
  draftAuthorLabel,
  draftCanNotify,
  draftExpiry,
  draftFields,
  draftState,
  draftStateConfig,
  draftVerbLabel,
} from "@/data/drafts.client";
import { entityKinds } from "@/data/entity-refs.client";
import { useNow } from "@/hooks/use-now";
import { formatDistanceToNowShort } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

export function Client({ id }: { id: number }) {
  const trpc = useTRPC();
  const now = useNow(60_000);
  const { data: draft } = useQuery(trpc.draft.get.queryOptions({ id }));
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { publish, update, discard, isPending } = useDraftActions();
  // null = pristine: the field follows the saved draft, so a background
  // refetch never clobbers an unsaved edit.
  const [title, setTitle] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [notify, setNotify] = useState<boolean | null>(null);

  // The row the draft acts on, or the one it created once published.
  const targetType = draft?.resultType ?? draft?.subjectType ?? null;
  const targetId = draft?.resultId ?? draft?.subjectId ?? null;
  const { data: report } = useQuery({
    ...trpc.statusReport.get.queryOptions({ id: targetId ?? 0 }),
    enabled: targetType === "status_report" && targetId !== null,
    retry: false,
  });
  const { data: maintenance } = useQuery({
    ...trpc.maintenance.get.queryOptions({ id: targetId ?? 0 }),
    enabled: targetType === "maintenance" && targetId !== null,
    retry: false,
  });

  if (!draft) return null;

  const input = draft.input;
  const savedTitle = typeof input.title === "string" ? input.title : null;
  const savedMessage = typeof input.message === "string" ? input.message : null;
  const text = message ?? savedMessage ?? "";
  const pending = draft.status === "pending";
  const editable = pending && !isPending;
  const dirty =
    (title !== null && title !== savedTitle) ||
    (message !== null && message.trim() !== (savedMessage ?? "").trim());
  // a message the verb requires cannot be saved empty
  const invalid = savedMessage !== null && text.trim() === "";

  const canNotify =
    draftCanNotify(draft.verb) &&
    workspace?.limits["status-subscribers"] === true;
  const suggested = input.notify === true;
  const willNotify = canNotify && (notify ?? suggested);

  const state = draftState(draft);
  const config = dirty
    ? { label: "Unsaved changes", variant: "warning" as const }
    : draftStateConfig[state];
  const fields = draftFields(input);

  const nextInput = () => ({
    ...input,
    ...(title !== null ? { title } : {}),
    ...(message !== null ? { message: message.trim() } : {}),
  });
  const reset = () => {
    setTitle(null);
    setMessage(null);
  };
  // `reviewed`: the stale note was on screen, and the draft still fits the row.
  const save = (reviewed = false) =>
    update
      .mutateAsync({
        id,
        // an edit saved elsewhere since this screen loaded is not overwritten
        version: draft.version,
        input: nextInput(),
        subjectReviewed: reviewed || undefined,
      })
      .then(reset)
      .then(() => toast.success("Draft saved"))
      .catch((error) => toast.error(errorMessage(error)));
  // What is on screen is what goes out: unsaved edits are saved first.
  const publishNow = async () => {
    try {
      // The version on screen goes with the publish: an edit made elsewhere
      // since is refused, and so is a row that changed since.
      let version = draft.version;
      if (dirty) {
        const saved = await update.mutateAsync({
          id,
          version,
          input: nextInput(),
        });
        if (saved) version = saved.version;
        reset();
      }
      const result = await publish.mutateAsync({
        id,
        version,
        notify: draftCanNotify(draft.verb) ? willNotify : undefined,
      });
      toast.success(
        result.notified ? "Published, subscribers notified" : "Published",
      );
    } catch (error) {
      toast.error(errorMessage(error, "Failed to publish"));
    }
  };
  const extend = () =>
    update
      .mutateAsync({
        id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      })
      .then(() => toast.success("Draft reopened for 24 hours"))
      .catch((error) => toast.error(errorMessage(error)));

  const target =
    report && report.pageId !== null
      ? {
          label: report.title,
          href: entityKinds.statusReport.href({
            id: report.id,
            pageId: report.pageId,
          }),
        }
      : maintenance && maintenance.pageId !== null
        ? {
            label: maintenance.title,
            href: entityKinds.maintenance.href({
              id: maintenance.id,
              pageId: maintenance.pageId,
            }),
          }
        : null;
  const expiry = draftExpiry(draft, now);

  const properties = (
    <>
      <PropertySection label="Properties">
        <PropertyItem
          label="Status"
          icon={<StatusDot variant={config.variant} />}
        >
          {config.label}
        </PropertyItem>
        <PropertyItem label="Kind">{draftVerbLabel(draft.verb)}</PropertyItem>
        {target ? (
          <PropertyItem
            label={draft.resultId !== null ? "Published as" : "Acts on"}
            href={target.href}
          >
            {target.label}
          </PropertyItem>
        ) : null}
        {expiry ? (
          <PropertyItem label="Expiry">
            <HoverCardTimestamp date={draft.expiresAt} side="left">
              <Text>{expiry}</Text>
            </HoverCardTimestamp>
          </PropertyItem>
        ) : null}
        <PropertyItem label="Drafted by" inline="hide">
          {draftAuthorLabel(draft)}
        </PropertyItem>
        <PropertyItem label="Drafted" inline="hide">
          <HoverCardTimestamp date={draft.createdAt} side="left">
            <Text>{formatDistanceToNowShort(draft.createdAt)}</Text>
          </HoverCardTimestamp>
        </PropertyItem>
        {draft.publishedAt ? (
          <PropertyItem label="Published by" inline="hide">
            {draft.publishedByUser?.name}
          </PropertyItem>
        ) : null}
      </PropertySection>
      {fields.length > 0 ? (
        <PropertySection label="Details" inline="hide">
          {fields.map((field) => (
            <PropertyItem key={field.name} label={field.label}>
              {field.value}
            </PropertyItem>
          ))}
        </PropertySection>
      ) : null}
    </>
  );

  return (
    <>
      <SectionGroup>
        <DetailHeader>
          <DetailTitleRow>
            <DetailTitle>
              {savedTitle !== null && pending ? (
                <DetailInput
                  aria-label="Title"
                  required
                  maxLength={256}
                  disabled={!editable}
                  value={title ?? savedTitle}
                  onCommit={setTitle}
                />
              ) : (
                (draft.summary?.title ?? draftVerbLabel(draft.verb))
              )}
            </DetailTitle>
          </DetailTitleRow>
          <DetailDescription>
            {pending
              ? "Not published. Nothing here is on a status page, and no subscriber was notified."
              : draft.status === "published"
                ? "This draft was published. What it held is on the status page."
                : "This draft was discarded. Nothing it held was published."}
          </DetailDescription>
          <PropertiesInline>{properties}</PropertiesInline>
        </DetailHeader>
        <DetailMain>
          {pending && draft.expired ? (
            <Note color="warning" size="sm">
              This draft expired and can no longer be published as it is.
              <NoteButton disabled={isPending} onClick={extend}>
                Reopen for 24 hours
              </NoteButton>
            </Note>
          ) : null}
          {draft.stale ? (
            <Note color="warning" size="sm">
              {target
                ? `${target.label} changed after this draft was saved.`
                : "What this draft acts on changed after it was saved."}{" "}
              Check that the draft still fits, then confirm.
              <NoteButton
                disabled={isPending || invalid}
                onClick={() => save(true)}
              >
                Still fits, save
              </NoteButton>
            </Note>
          ) : null}
          {savedMessage !== null ? (
            <Composer size="lg" defaultValue={pending ? "write" : "preview"}>
              <ComposerTextarea
                scroll
                aria-label="Message"
                readOnly={!editable}
                value={text}
                onChange={(e) => setMessage(e.target.value)}
              />
              <ComposerPreview scroll value={text} />
              <ComposerFooter>
                <ComposerNote>
                  {draftCanNotify(draft.verb) && pending ? (
                    <ComposerNotifyToggle
                      canNotify={canNotify}
                      pressed={willNotify}
                      onPressedChange={setNotify}
                    />
                  ) : null}
                </ComposerNote>
                <ComposerActions>
                  <ComposerPreviewToggle />
                  {pending ? (
                    <DraftButtons
                      busy={isPending}
                      canSave={dirty && !invalid}
                      canPublish={!draft.expired && !draft.stale && !invalid}
                      willNotify={willNotify}
                      onSave={() => save()}
                      onPublish={publishNow}
                      onDiscard={() =>
                        discard
                          .mutateAsync({ id })
                          .then(() => toast.success("Draft discarded"))
                          .catch((error) => toast.error(errorMessage(error)))
                      }
                    />
                  ) : null}
                </ComposerActions>
              </ComposerFooter>
            </Composer>
          ) : (
            <Stack gap="3">
              <Text as="p" size="sm" tone="muted">
                {draft.summary?.text || "This draft changes no text."}
              </Text>
              {pending ? (
                <Stack direction="row" align="center" gap="2">
                  <DraftButtons
                    busy={isPending}
                    canSave={dirty}
                    canPublish={!draft.expired && !draft.stale}
                    willNotify={false}
                    onSave={() => save()}
                    onPublish={publishNow}
                    onDiscard={() =>
                      discard
                        .mutateAsync({ id })
                        .then(() => toast.success("Draft discarded"))
                        .catch((error) => toast.error(errorMessage(error)))
                    }
                  />
                </Stack>
              ) : null}
            </Stack>
          )}
        </DetailMain>
      </SectionGroup>
      <AppPanel view="draft" title="Properties">
        <PropertiesPanel>{properties}</PropertiesPanel>
      </AppPanel>
    </>
  );
}

/** Discard, Save and Publish, in that order: the primary action sits last. */
function DraftButtons({
  busy,
  canSave,
  canPublish,
  willNotify,
  onSave,
  onPublish,
  onDiscard,
}: {
  busy: boolean;
  canSave: boolean;
  canPublish: boolean;
  willNotify: boolean;
  onSave: () => void;
  onPublish: () => void;
  onDiscard: () => void;
}) {
  return (
    <Stack direction="row" align="center" gap="2">
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button size="sm" variant="ghost" disabled={busy}>
            Discard
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this draft?</AlertDialogTitle>
            <AlertDialogDescription>
              Nothing is published. The text stays in the audit log.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onDiscard}>Discard</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Button
        size="sm"
        variant="outline"
        disabled={busy || !canSave}
        onClick={onSave}
      >
        Save
      </Button>
      <Button size="sm" disabled={busy || !canPublish} onClick={onPublish}>
        {willNotify ? "Publish and notify" : "Publish"}
      </Button>
    </Stack>
  );
}
