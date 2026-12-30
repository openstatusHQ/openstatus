"use client";

import type { Condition } from "@openstatus/escalation";
import { Text } from "@openstatus/ui/components/custom/text";
import type { EdgeProps, NodeProps, ReactFlowInstance } from "@xyflow/react";
import { Fragment, useMemo, useRef } from "react";

import {
  FlowAdd,
  FlowArm,
  FlowCanvas,
  FlowHandles,
  FlowInsert,
  FlowGutterEdge,
  FlowInsertEdge,
  FlowMark,
  FlowStep,
  FlowTrigger,
} from "@/components/content/flow/flow";
import {
  type Issue,
  type Position,
  ROOT,
  type Step,
} from "@/lib/escalation-path/draft";
import {
  type ArmData,
  STEP_HEIGHT,
  STEP_WIDTH,
  TRIGGER_ID,
  buildGraph,
} from "@/lib/escalation-path/graph";
import { severitiesOf, severityVariant } from "@/lib/escalation-path/marks";
import {
  conditionText,
  stepText,
  triggerText,
} from "@/lib/escalation-path/text";

import { useEscalationEditor } from "./editor";
import { STEP_META, StepLabel, StepTime } from "./step-label";
import { AddStepMenu } from "./step-menu";

const toneOf = (issues: Issue[] | undefined) =>
  issues?.some((issue) => issue.severity === "error")
    ? "error"
    : issues
      ? "warning"
      : undefined;

function StepNode({ id, data }: NodeProps) {
  // safe because buildGraph gives every "step" node this data
  const { step } = data as { step: Step };
  const { selected, select, byNode, channelName } = useEscalationEditor();
  const issues = byNode.get(id);
  return (
    <>
      <FlowHandles loop />
      <FlowStep
        icon={STEP_META[step.type].icon}
        issue={toneOf(issues)}
        // the label drops detail: the sentence stays one hover away
        title={stepText(step, channelName)}
        aria-pressed={selected === id}
        onClick={() => select(selected === id ? null : id)}
        time={<StepTime id={id} />}
      >
        <StepLabel step={step} />
      </FlowStep>
    </>
  );
}

export const armLabel = (arm: ArmData) =>
  arm.kind === "else" ? "Otherwise" : arm.first ? "If" : "Else if";

/** A condition on an arm: a severity carries its square, as it does on an incident. */
function ArmCondition({ when }: { when: Condition }) {
  const severities = severitiesOf(when);
  if (!severities || severities.length === 0) return conditionText(when);
  // the arm is narrow: the squares say "severity", and past three the rest
  // is a count. A screen reader still gets the words
  const shown = severities.length > 3 ? severities.slice(0, 2) : severities;
  const more = severities.length - shown.length;
  return (
    <>
      <Text srOnly>severity is </Text>
      {shown.map((severity, i) => (
        <Fragment key={severity}>
          {i > 0 ? " " : null}
          <FlowMark variant={severityVariant(severity)} />
          {severity}
        </Fragment>
      ))}
      {more > 0 ? (
        <>
          {` +${more}`}
          <Text srOnly>: {severities.slice(shown.length).join(", ")}</Text>
        </>
      ) : null}
    </>
  );
}

function ArmNode({ id, data }: NodeProps) {
  // safe because buildGraph gives every "arm" node this data
  const arm = data as ArmData;
  const { selected, select, byNode } = useEscalationEditor();
  const issues = arm.kind === "case" ? byNode.get(arm.caseId) : undefined;
  return (
    <>
      <FlowHandles />
      <FlowArm
        label={armLabel(arm)}
        issue={toneOf(issues)}
        aria-pressed={selected === id}
        onClick={() => select(selected === id ? null : id)}
      >
        {arm.kind === "case" ? (
          <ArmCondition when={arm.when} />
        ) : arm.empty ? (
          "carry on"
        ) : null}
      </FlowArm>
    </>
  );
}

export const TRIGGER = TRIGGER_ID;

function TriggerNode() {
  const { draft, sources, selected, select } = useEscalationEditor();
  return (
    <>
      <FlowHandles />
      <FlowTrigger
        title="When an alert comes in"
        aria-pressed={selected === TRIGGER}
        onClick={() => select(selected === TRIGGER ? null : TRIGGER)}
      >
        {triggerText(
          draft,
          (id) => sources.find((s) => s.id === id)?.name ?? `Source #${id}`,
        )}
      </FlowTrigger>
    </>
  );
}

function AddNode() {
  const { draft } = useEscalationEditor();
  return (
    <>
      <FlowHandles />
      <AddStepMenu at={{ ref: ROOT, index: draft.steps.length }}>
        <FlowAdd>Add step</FlowAdd>
      </AddStepMenu>
    </>
  );
}

function TailNode({ data }: NodeProps) {
  // safe because buildGraph gives every "tail" node this data
  const { at } = data as { at: Pick<Position, "ref" | "index"> };
  const label =
    at.ref.slot === "steps"
      ? "Add step at the end of this round"
      : "Add step at the end of this branch";
  return (
    <>
      <FlowHandles loop />
      <AddStepMenu at={at}>
        <FlowInsert aria-label={label} title={label} />
      </AddStepMenu>
    </>
  );
}

function InsertEdge(props: EdgeProps) {
  // safe because buildGraph sets `lift` on every "insert" edge
  const { at, lift } = props.data as { at?: Position; lift: number };
  return (
    <FlowInsertEdge {...props} lift={lift}>
      {at ? (
        <AddStepMenu at={at}>
          <FlowInsert aria-label="Add step here" />
        </AddStepMenu>
      ) : null}
    </FlowInsertEdge>
  );
}

const nodeTypes = {
  step: StepNode,
  arm: ArmNode,
  trigger: TriggerNode,
  add: AddNode,
  tail: TailNode,
};
function GutterEdge(props: EdgeProps) {
  // safe because buildGraph sets `reach` on every "gutter" edge
  const { at, reach, lift, label } = props.data as {
    at?: Position;
    reach: number;
    lift?: number;
    label?: string;
  };
  return (
    <FlowGutterEdge {...props} reach={reach} lift={lift ?? 0} label={label}>
      {at ? (
        <AddStepMenu at={at}>
          <FlowInsert aria-label="Add step here" />
        </AddStepMenu>
      ) : null}
    </FlowGutterEdge>
  );
}

const edgeTypes = { insert: InsertEdge, gutter: GutterEdge };

/** The path as a graph. Returns what the panel needs to edit the selection and jump to a step. */
export function useEscalationGraph() {
  const { draft, selected, select } = useEscalationEditor();
  const graph = useMemo(() => buildGraph(draft), [draft]);
  const flow = useRef<ReactFlowInstance | null>(null);

  return {
    graph,
    step: selected ? graph.steps.get(selected) : undefined,
    arm: selected ? graph.arms.get(selected) : undefined,
    onReady: (instance: ReactFlowInstance) => {
      flow.current = instance;
    },
    /** Select a step and bring it to the middle of the canvas. */
    jump: (id: string) => {
      const node = graph.nodes.find((n) => n.id === id);
      if (node) {
        void flow.current?.setCenter(
          node.position.x + STEP_WIDTH / 2,
          node.position.y + STEP_HEIGHT / 2,
          { zoom: 1 },
        );
      }
      select(id);
    },
  };
}

export function EscalationCanvas({
  graph,
  onReady,
  children,
}: Pick<ReturnType<typeof useEscalationGraph>, "graph" | "onReady"> & {
  /** Floats over the canvas: the save bar. */
  children?: React.ReactNode;
}) {
  const { select } = useEscalationEditor();
  const head = graph.nodes.find((n) => n.id === TRIGGER_ID);
  return (
    <FlowCanvas
      nodes={graph.nodes}
      edges={graph.edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      head={(head?.position.x ?? 0) + STEP_WIDTH / 2}
      onReady={onReady}
      onPaneClick={() => select(null)}
    >
      {children}
    </FlowCanvas>
  );
}
