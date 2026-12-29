"use client";

import { normalizeEscalationPath } from "@openstatus/escalation";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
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
  EscalationCanvas,
  TRIGGER,
  useEscalationGraph,
} from "@/components/escalation-paths/canvas";
import {
  EscalationEditorProvider,
  useEscalationEditor,
} from "@/components/escalation-paths/editor";
import {
  ArmPanel,
  PathProperties,
  StepPanel,
  TriggerPanel,
} from "@/components/escalation-paths/panel";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type Path = { id: number; name: string; enabled: boolean; version: number };

function Editor({ path }: { path: Path }) {
  const router = useRouter();
  const { draft, dirty, issues, reset, saved, selected } =
    useEscalationEditor();
  const { graph, step, arm, onReady, jump } = useEscalationGraph();
  const rename = useUpdateEscalationPath(path.id);
  const save = useUpdateEscalationPath(path.id);
  const status = useToggleEscalationPath(path);
  const onDeleted = () => router.push("/on-call/escalation-paths");
  const blocked = issues.some((issue) => issue.severity === "error");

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
                <DetailSectionCount>{draft.steps.length}</DetailSectionCount>
              </DetailSectionTitle>
              <Stack direction="row" gap="2" align="center">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!dirty || save.isPending}
                  onClick={reset}
                >
                  Discard
                </Button>
                <Button
                  size="sm"
                  disabled={!dirty || blocked || save.isPending}
                  onClick={() => {
                    const promise = save
                      .mutateAsync({ id: path.id, definition: draft })
                      .then(() => saved(draft));
                    toast.promise(promise, {
                      loading: "Saving...",
                      success: "Saved",
                      error: (error) => errorMessage(error),
                    });
                  }}
                >
                  Save changes
                </Button>
              </Stack>
            </DetailSectionHeader>
            <EscalationCanvas graph={graph} onReady={onReady} />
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
      initial={initial}
      channels={channels}
      sources={sources}
    >
      <Editor path={path} />
    </EscalationEditorProvider>
  );
}
