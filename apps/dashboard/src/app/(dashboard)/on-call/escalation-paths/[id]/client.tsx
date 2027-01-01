"use client";

import { normalizeEscalationPath } from "@openstatus/escalation";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Switch } from "@openstatus/ui/components/ui/switch";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo } from "react";
import { toast } from "sonner";

import {
  DetailActions,
  DetailHeader,
  DetailInput,
  DetailMain,
  DetailSection,
  DetailSectionCount,
  DetailSectionHeader,
  DetailSectionTitle,
  DetailTitle,
  DetailTitleRow,
} from "@/components/content/detail/detail";
import {
  PropertiesInline,
  PropertiesPanel,
} from "@/components/content/detail/properties";
import { AppPanel } from "@/components/content/layout/app-panel";
import { SectionGroup } from "@/components/content/layout/section";
import {
  EscalationPathActions,
  useToggleEscalationPath,
  useUpdateEscalationPath,
} from "@/components/dropdowns/escalation-path-actions";
import {
  armLabel,
  EscalationCanvas,
  TRIGGER,
  useEscalationGraph,
} from "@/components/escalation-paths/canvas";
import {
  EscalationEditorProvider,
  forgetKept,
  useEscalationEditor,
} from "@/components/escalation-paths/editor";
import {
  ArmPanel,
  PathProperties,
  StepPanel,
  TriggerPanel,
} from "@/components/escalation-paths/panel";
import { SaveBar } from "@/components/escalation-paths/save-bar";
import { STEP_META } from "@/components/escalation-paths/step-label";
import { StepMenu } from "@/components/escalation-paths/step-menu";
import { useUnsavedGuard } from "@/hooks/use-unsaved-guard";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type Path = { id: number; name: string; enabled: boolean; version: number };

function Editor({ path }: { path: Path }) {
  const router = useRouter();
  const {
    draft,
    dirty,
    issues,
    reset,
    restore,
    saved,
    baseVersion,
    rebase,
    restored,
    acknowledgeRestored,
    selected,
    advanced,
    setAdvanced,
  } = useEscalationEditor();
  const { graph, step, arm, onReady, jump } = useEscalationGraph();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  useUnsavedGuard(dirty);
  const storageKey = draftKey(path.id);
  // said once: the page did not open on what is saved
  useEffect(() => {
    if (!restored) return;
    acknowledgeRestored();
    toast("Unsaved changes restored", {
      // one toast, however often the effect runs before the flag clears
      id: "escalation-path-draft-restored",
      description: "From your last visit to this path in this tab.",
    });
  }, [restored, acknowledgeRestored]);
  const rename = useUpdateEscalationPath(path.id);
  const save = useUpdateEscalationPath(path.id);
  const status = useToggleEscalationPath(path);
  const onDeleted = () => router.push("/on-call/escalation-paths");
  const errors = issues.filter((issue) => issue.severity === "error").length;

  const properties = (
    <PathProperties
      enabled={path.enabled}
      saving={status.isPending}
      version={path.version}
      onEnabledChange={status.set}
      onJump={jump}
      graph={graph}
    />
  );

  return (
    <>
      <SectionGroup>
        <DetailHeader>
          <DetailTitleRow>
            <DetailTitle>
              <DetailInput
                aria-label="Name"
                required
                maxLength={256}
                disabled={rename.isPending}
                value={path.name}
                onCommit={(name) => {
                  const promise = rename.mutateAsync({ id: path.id, name });
                  toast.promise(promise, {
                    loading: "Saving...",
                    success: "Saved",
                    error: (error) => errorMessage(error),
                  });
                }}
              />
            </DetailTitle>
            <DetailActions>
              <EscalationPathActions path={path} onDeleted={onDeleted} />
            </DetailActions>
          </DetailTitleRow>
          <PropertiesInline>{properties}</PropertiesInline>
        </DetailHeader>
        <DetailMain>
          <DetailSection id="steps">
            <DetailSectionHeader>
              <DetailSectionTitle variant="heading">
                Steps
                <DetailSectionCount>{graph.steps.size}</DetailSectionCount>
              </DetailSectionTitle>
              <Stack direction="row" gap="2" align="center">
                <Text
                  as="label"
                  htmlFor="escalation-advanced"
                  size="sm"
                  tone="muted"
                >
                  Advanced
                </Text>
                <Switch
                  id="escalation-advanced"
                  checked={advanced}
                  onCheckedChange={setAdvanced}
                />
              </Stack>
            </DetailSectionHeader>
            <EscalationCanvas graph={graph} onReady={onReady}>
              {dirty ? (
                <SaveBar
                  errors={errors}
                  saving={save.isPending}
                  onDiscard={() => {
                    const discarded = draft;
                    const from = reset();
                    toast("Changes discarded", {
                      action: {
                        label: "Undo",
                        onClick: () => restore(discarded, from),
                      },
                    });
                  }}
                  onSave={() => {
                    const promise = save
                      .mutateAsync({
                        id: path.id,
                        definition: draft,
                        version: baseVersion,
                      })
                      .then((updated) => {
                        // first, and not through the editor: it may be gone
                        forgetKept(storageKey, draft);
                        saved(draft, updated.version);
                      });
                    promise.catch(async (error: unknown) => {
                      if (
                        !isTRPCClientError(error) ||
                        error.data?.code !== "CONFLICT"
                      ) {
                        return;
                      }
                      // someone else saved first: load theirs and keep this
                      // draft, which the next save replaces theirs with
                      const latest = await queryClient
                        .fetchQuery({
                          ...trpc.escalationPath.get.queryOptions({
                            id: path.id,
                          }),
                          staleTime: 0,
                        })
                        .catch(() => undefined);
                      if (latest) rebase(draft, latest.version);
                    });
                    toast.promise(promise, {
                      loading: "Saving...",
                      success: "Saved",
                      error: (error) => errorMessage(error),
                    });
                  }}
                />
              ) : null}
            </EscalationCanvas>
          </DetailSection>
        </DetailMain>
      </SectionGroup>
      <AppPanel
        view="escalation-path"
        title={
          step
            ? "Step"
            : arm
              ? "Condition"
              : selected === TRIGGER
                ? "Trigger"
                : "Properties"
        }
        heading={
          step
            ? STEP_META[step.step.type].label
            : arm
              ? armLabel(arm)
              : undefined
        }
        actions={step ? <StepMenu step={step.step} at={step.at} /> : undefined}
      >
        {step ? (
          <StepPanel step={step.step} at={step.at} />
        ) : arm ? (
          <ArmPanel arm={arm} />
        ) : selected === TRIGGER ? (
          <TriggerPanel />
        ) : (
          <PropertiesPanel>{properties}</PropertiesPanel>
        )}
      </AppPanel>
    </>
  );
}

const draftKey = (id: number) => `escalation-path-draft:${id}`;

export function Client({ id }: { id: number }) {
  const trpc = useTRPC();
  const { data: path } = useQuery(trpc.escalationPath.get.queryOptions({ id }));
  const { data: channels = [] } = useQuery(
    trpc.notification.list.queryOptions(),
  );
  const { data: sources = [] } = useQuery(trpc.alertSource.list.queryOptions());
  const definition = path?.definition;
  // stable while the saved definition is: the editor is dirty by identity
  const initial = useMemo(
    () => (definition ? normalizeEscalationPath(definition) : undefined),
    [definition],
  );

  if (!path || !initial) return null;

  return (
    <EscalationEditorProvider
      // one editor per path: a draft must never carry over to, or be kept
      // under, another path
      key={path.id}
      storageKey={draftKey(path.id)}
      initial={initial}
      version={path.version}
      channels={channels}
      sources={sources}
    >
      <Editor path={path} />
    </EscalationEditorProvider>
  );
}
