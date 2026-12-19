"use client";

import {
  PLAYBOOK_DESCRIPTION_MAX_CHARS,
  PLAYBOOK_MAX_CHARS,
  PLAYBOOK_TITLE_MAX_CHARS,
  isBuiltinPlaybookSlug,
  playbookDefaultDescription,
  playbookDefaultTitle,
} from "@openstatus/db/src/schema/playbooks/constants";
import {
  PLAYBOOK_VARIABLE_VALUE_MAX_CHARS,
  type PlaybookVariables,
  playbookVariableNames,
  playbookVariableValue,
  renderPlaybook,
} from "@openstatus/db/src/schema/playbooks/variables";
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { InlineCode } from "@/components/common/inline/code";
import { HoverCardTimestamp } from "@/components/common/overlay/hover-card-timestamp";
import { StatusDot } from "@/components/common/status/dot";
import {
  Composer,
  ComposerCount,
  ComposerActions,
  ComposerFooter,
  ComposerPreview,
  ComposerPreviewToggle,
  ComposerTextarea,
} from "@/components/content/detail/composer";
import {
  DetailActions,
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
import { PropertyInput } from "@/components/content/detail/property-list";
import { AppPanel } from "@/components/content/layout/app-panel";
import { SectionGroup } from "@/components/content/layout/section";
import { PlaybookRowActions } from "@/components/data-table/playbooks/data-table-row-actions";
import { playbookTemplate } from "@/data/playbooks.client";
import { formatDistanceToNowShort } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type Heading = { title?: string; description?: string };

export function Client({ slug }: { slug: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: playbook } = useQuery(trpc.playbook.get.queryOptions({ slug }));
  // null = pristine: the editor follows the server copy, so a background
  // refetch never clobbers unsaved edits.
  const [draft, setDraft] = useState<string | null>(null);
  const builtin = isBuiltinPlaybookSlug(slug);
  // a custom playbook has no template to start from or go back to
  const template = builtin ? playbookTemplate[slug] : "";
  // An unwritten playbook opens on the template, which can be saved as is.
  const server = playbook?.content ?? template;
  const content = draft ?? server;
  // same rule as the text: null follows the server copy
  const [values, setValues] = useState<PlaybookVariables | null>(null);
  const serverValues = playbook?.variables ?? {};
  const variables = values ?? serverValues;
  // Edits that go with Save: before the playbook exists, or while the text has unsaved changes.
  const [heading, setHeading] = useState<Heading>({});
  const title = heading.title ?? playbook?.title ?? playbookDefaultTitle(slug);
  const description =
    heading.description ||
    playbook?.description ||
    playbookDefaultDescription(slug);

  const refresh = (saved: string) =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: trpc.playbook.get.queryKey({ slug }),
      }),
      queryClient.invalidateQueries({
        queryKey: trpc.playbook.list.queryKey(),
      }),
    ]).then(() => {
      // text typed while the save was in flight stays in the editor
      setDraft((current) => (current === saved ? null : current));
      setValues(null);
      setHeading({});
    });
  const onError = (error: unknown) => {
    toast.error(errorMessage(error));
  };

  const onSaved = (_data: unknown, saved: { content: string }) => {
    toast.success("Playbook saved");
    return refresh(saved.content);
  };
  // the first save of a built-in slug creates the playbook; every later one updates it
  const create = useMutation(
    trpc.playbook.create.mutationOptions({ onSuccess: onSaved, onError }),
  );
  const update = useMutation(
    trpc.playbook.update.mutationOptions({ onSuccess: onSaved, onError }),
  );
  // The heading and a value save on their own, like the properties of an incident; the text does not.
  const saveProperty = useMutation(
    trpc.playbook.update.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries({ queryKey: trpc.playbook.pathKey() }),
      onError,
    }),
  );
  // A property save resends the saved text, so while the text has unsaved
  // changes every property goes with Save instead: two writes cannot cross.
  const textDirty = draft !== null && draft.trim() !== server;
  // Only for a variable the saved text already uses; the server drops the others.
  const saveValue = (name: string) => {
    // a write in flight is not in the copy this one resends; the value stays unsaved for Save
    if (!playbook || textDirty || saveProperty.isPending) return;
    if (!playbookVariableNames(playbook.content).includes(name)) return;
    const value = (playbookVariableValue(variables, name) ?? "").trim();
    if (value === (playbookVariableValue(serverValues, name) ?? "")) return;
    saveProperty.mutate({
      slug,
      content: playbook.content,
      variables: { ...variables, [name]: value },
    });
  };
  const saveHeading = (patch: Heading) => {
    if (!playbook || textDirty) return setHeading({ ...heading, ...patch });
    saveProperty.mutate({
      slug,
      content: playbook.content,
      variables: serverValues,
      ...patch,
    });
  };

  // The default tab depends on the server copy; mounting earlier would pin it.
  // A custom playbook that was just deleted has nothing left to show.
  if (playbook === undefined || (!playbook && !builtin)) return null;

  const names = playbookVariableNames(content);
  const rendered = renderPlaybook(content, variables);
  // the cap applies to the text as written and with its variables filled in
  const length = Math.max(rendered.trim().length, content.trim().length);
  const tooLong = length > PLAYBOOK_MAX_CHARS;
  const dirty =
    textDirty ||
    Object.keys(heading).length > 0 ||
    names.some(
      (name) =>
        (playbookVariableValue(variables, name) ?? "").trim() !==
        (playbookVariableValue(serverValues, name) ?? "").trim(),
    );
  const busy = create.isPending || update.isPending || saveProperty.isPending;
  const canSave = !busy && (dirty || !playbook) && length > 0 && !tooLong;
  const submit = () =>
    playbook
      ? update.mutate({ slug, content, variables, ...heading })
      : create.mutate({ slug, title, description, content, variables });

  const status = dirty
    ? { label: "Unsaved changes", variant: "warning" as const }
    : playbook
      ? { label: "Written", variant: "success" as const }
      : { label: "Template, not saved", variant: "default" as const };

  const properties = (
    <>
      <PropertySection label="Properties">
        <PropertyItem
          label="Status"
          icon={<StatusDot variant={status.variant} />}
        >
          {status.label}
        </PropertyItem>
        <PropertyItem label="Slug" inline="hide">
          {slug}
        </PropertyItem>
        {/* a template has no history yet: panel only */}
        <PropertyItem label="Last update" inline={playbook ? "show" : "hide"}>
          {playbook ? (
            <HoverCardTimestamp date={playbook.updatedAt} side="left">
              <Text>{formatDistanceToNowShort(playbook.updatedAt)}</Text>
            </HoverCardTimestamp>
          ) : null}
        </PropertyItem>
        <PropertyItem label="Edited by" inline="hide">
          {playbook?.updatedByUser?.name}
        </PropertyItem>
        <PropertyItem label="Created by" inline="hide">
          {playbook?.createdByUser?.name}
        </PropertyItem>
      </PropertySection>
      {names.length === 0 ? (
        <PropertySection label="Variables" summary="None" muted>
          <Text as="p" tone="muted" size="sm">
            Write <InlineCode>{"{{name}}"}</InlineCode> in the text to add a
            variable, then set its value here.
          </Text>
        </PropertySection>
      ) : (
        <PropertySection label="Variables" count={names.length}>
          {names.map((name) => {
            const value = playbookVariableValue(variables, name) ?? "";
            return (
              <PropertyItem
                key={name}
                label={name}
                mono
                muted={!value}
                editor={
                  <PropertyInput
                    aria-label={name}
                    placeholder="Not set"
                    maxLength={PLAYBOOK_VARIABLE_VALUE_MAX_CHARS}
                    value={value}
                    onChange={(e) =>
                      setValues({ ...variables, [name]: e.target.value })
                    }
                    onBlur={() => saveValue(name)}
                    // Escape closes the line's popover, which removes the
                    // input without a blur
                    onKeyDown={(e) => {
                      if (e.key === "Escape") saveValue(name);
                    }}
                  />
                }
              >
                {value || "Not set"}
              </PropertyItem>
            );
          })}
        </PropertySection>
      )}
    </>
  );

  return (
    <>
      <SectionGroup>
        <DetailHeader>
          <DetailTitleRow>
            <DetailTitle>
              <DetailInput
                aria-label="Title"
                required
                maxLength={PLAYBOOK_TITLE_MAX_CHARS}
                disabled={saveProperty.isPending}
                value={title}
                onCommit={(title) => saveHeading({ title })}
              />
            </DetailTitle>
            {playbook ? (
              <DetailActions>
                <PlaybookRowActions
                  slug={slug}
                  title={playbook.title}
                  written
                  edit={false}
                />
              </DetailActions>
            ) : null}
          </DetailTitleRow>
          <DetailDescription>
            <DetailInput
              multiline
              required
              aria-label="Description"
              placeholder="Add a description…"
              maxLength={PLAYBOOK_DESCRIPTION_MAX_CHARS}
              disabled={saveProperty.isPending}
              value={description}
              onCommit={(description) => saveHeading({ description })}
            />
          </DetailDescription>
          <PropertiesInline>{properties}</PropertiesInline>
        </DetailHeader>
        <DetailMain>
          <Composer size="lg" defaultValue={playbook ? "preview" : "write"}>
            <ComposerTextarea
              scroll
              aria-label={`${title} playbook`}
              value={content}
              onChange={(e) => setDraft(e.target.value)}
              onSubmit={canSave ? submit : undefined}
            />
            <ComposerPreview
              scroll
              // values as inline code, so the preview shows where a variable was filled in
              value={renderPlaybook(content, variables, (value) =>
                value.includes("`") ? value : `\`${value}\``,
              )}
            />
            <ComposerFooter>
              <ComposerCount over={tooLong}>
                {length.toLocaleString("en-US")} /{" "}
                {PLAYBOOK_MAX_CHARS.toLocaleString("en-US")}
              </ComposerCount>
              <ComposerActions>
                <ComposerPreviewToggle />
                <Stack direction="row" align="center" gap="2">
                  {builtin ? (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy || content.trim() === template}
                        >
                          Reset template
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>
                            Reset to the template?
                          </AlertDialogTitle>
                          <AlertDialogDescription>
                            The text in the editor is replaced by the default
                            template. Nothing is saved until you click Save.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction onClick={() => setDraft(template)}>
                            Reset
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  ) : null}
                  <Button size="sm" disabled={!canSave} onClick={submit}>
                    Save
                  </Button>
                </Stack>
              </ComposerActions>
            </ComposerFooter>
          </Composer>
        </DetailMain>
      </SectionGroup>
      <AppPanel view="playbook" kind="detail" title="Properties">
        <PropertiesPanel>{properties}</PropertiesPanel>
      </AppPanel>
    </>
  );
}
