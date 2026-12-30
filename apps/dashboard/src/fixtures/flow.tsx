"use client";

import { Notification, Pending, Refresh } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import type { Edge, EdgeProps, Node, NodeProps } from "@xyflow/react";
import { createContext, useContext, useState } from "react";

import {
  FlowAdd,
  FlowArm,
  FlowBar,
  FlowBarText,
  FlowCanvas,
  FlowGlyphs,
  FlowMark,
  FlowGutterEdge,
  FlowHandles,
  FlowInsert,
  FlowInsertEdge,
  FlowIssue,
  FlowStep,
  FlowTime,
  FlowTrigger,
  FlowValue,
} from "@/components/content/flow/flow";
import { config } from "@/data/notifications.client";

const W = 216;
const at = (id: string, type: string, y: number, h: number, x = 0): Node => ({
  id,
  type,
  position: { x, y },
  width: W,
  height: h,
  data: {},
  style: { pointerEvents: "all" },
});

const NODES: Node[] = [
  at("trigger", "trigger", 0, 56),
  at("notify", "notify", 88, 36),
  at("wait", "wait", 156, 36),
  at("repeat", "repeat", 224, 36),
  at("if", "arm", 292, 28, -120),
  at("else", "arm", 292, 28, 120),
  at("add", "add", 352, 32),
];

const EDGES: Edge[] = [
  { id: "a", source: "trigger", target: "notify", type: "insert" },
  { id: "b", source: "notify", target: "wait", type: "insert" },
  { id: "c", source: "wait", target: "repeat", type: "insert" },
  { id: "d", source: "repeat", target: "if", type: "plain" },
  { id: "e", source: "repeat", target: "else", type: "plain" },
  { id: "f", source: "if", target: "add", type: "plain" },
  { id: "g", source: "else", target: "add", type: "plain" },
  {
    id: "h",
    source: "wait",
    target: "notify",
    type: "gutter",
    sourceHandle: "loop-out",
    targetHandle: "loop-in",
  },
];

const Selection = createContext<{
  selected: string | null;
  setSelected: (id: string | null) => void;
}>({ selected: null, setSelected: () => {} });

function usePress(id: string) {
  const { selected, setSelected } = useContext(Selection);
  return {
    "aria-pressed": selected === id,
    onClick: () => setSelected(selected === id ? null : id),
  };
}

function TriggerNode({ id }: NodeProps) {
  return (
    <>
      <FlowHandles />
      <FlowTrigger title="When an alert comes in" {...usePress(id)}>
        severity is critical or major, from a source with a long name
      </FlowTrigger>
    </>
  );
}

function NotifyNode({ id }: NodeProps) {
  return (
    <>
      <FlowHandles loop />
      <FlowStep
        icon={Notification}
        issue="warning"
        time={<FlowTime meaning="Starts with the trigger">0m</FlowTime>}
        {...usePress(id)}
      >
        Notify{" "}
        <FlowGlyphs
          glyphs={[
            { key: "slack", icon: config.slack.icon },
            { key: "discord", icon: config.discord.icon },
          ]}
        />{" "}
        <FlowValue mono>4</FlowValue> <FlowMark variant="destructive" />
      </FlowStep>
    </>
  );
}

function WaitNode({ id }: NodeProps) {
  return (
    <>
      <FlowHandles loop />
      <FlowStep
        icon={Pending}
        time={
          <FlowTime meaning="Starts this long after the trigger">+5m</FlowTime>
        }
        {...usePress(id)}
      >
        Wait <FlowValue mono>1h30m</FlowValue>
      </FlowStep>
    </>
  );
}

function RepeatNode({ id }: NodeProps) {
  return (
    <>
      <FlowHandles loop />
      <FlowStep
        icon={Refresh}
        issue="error"
        time={
          <FlowTime meaning="Starts at the latest this long after the trigger">
            +1d12h35m
          </FlowTime>
        }
        {...usePress(id)}
      >
        Repeat <FlowValue mono>×20</FlowValue>
      </FlowStep>
    </>
  );
}

function ArmNode({ id }: NodeProps) {
  return (
    <>
      <FlowHandles />
      <FlowArm
        label={id === "if" ? "If" : "Otherwise"}
        issue={id === "if" ? "error" : undefined}
        {...usePress(id)}
      >
        {id === "if" ? "outside business hours and severity is minor" : null}
      </FlowArm>
    </>
  );
}

function AddNode() {
  return (
    <>
      <FlowHandles />
      <FlowAdd>Add step</FlowAdd>
    </>
  );
}

function InsertEdge(props: EdgeProps) {
  return (
    <FlowInsertEdge {...props} lift={16}>
      <FlowInsert aria-label="Add step here" />
    </FlowInsertEdge>
  );
}

// outside render: React Flow remounts every node when these change identity
const nodeTypes = {
  trigger: TriggerNode,
  notify: NotifyNode,
  wait: WaitNode,
  repeat: RepeatNode,
  arm: ArmNode,
  add: AddNode,
};
function PlainEdge(props: EdgeProps) {
  return <FlowInsertEdge {...props} lift={16} />;
}

function GutterEdge(props: EdgeProps) {
  return <FlowGutterEdge {...props} reach={20} lift={16} label="×3" />;
}

const edgeTypes = { insert: InsertEdge, plain: PlainEdge, gutter: GutterEdge };

export function FlowFixture() {
  const [selected, setSelected] = useState<string | null>("wait");
  return (
    <Selection.Provider value={{ selected, setSelected }}>
      <Stack gap="4">
        <FlowCanvas
          nodes={NODES}
          edges={EDGES}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          head={W / 2}
        >
          <FlowBar aria-label="Unsaved changes">
            <FlowBarText>Unsaved changes</FlowBarText>
            <Button variant="ghost" size="sm">
              Discard
            </Button>
            <Button size="sm">Save</Button>
          </FlowBar>
        </FlowCanvas>
        <Stack gap="2" align="start">
          <FlowIssue issue="error" onClick={() => setSelected("repeat")}>
            Repeat <FlowValue mono>×20</FlowValue>
          </FlowIssue>
          <FlowIssue issue="warning" onClick={() => setSelected("notify")}>
            Notify <FlowValue mono>4</FlowValue>
          </FlowIssue>
        </Stack>
      </Stack>
    </Selection.Provider>
  );
}
