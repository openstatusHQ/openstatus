"use client";

import { More } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@openstatus/ui/components/ui/dropdown-menu";
import { useRef } from "react";

import { PanelIconButton } from "@/components/content/detail/panel-form";
import type { Position, Step, StepType } from "@/lib/escalation-path/draft";

import { useEscalationEditor } from "./editor";
import { STEP_META } from "./step-label";

function StepTypeItems({ onPick }: { onPick: (type: StepType) => void }) {
  const { advanced } = useEscalationEditor();
  const types = (Object.keys(STEP_META) as StepType[]).filter(
    (type) =>
      // most paths are notify and wait: the rest is behind "Advanced"
      advanced || type === "notify" || type === "wait",
  );
  return (
    <>
      {types.map((type) => {
        const meta = STEP_META[type];
        return (
          <DropdownMenuItem key={type} onSelect={() => onPick(type)}>
            <Icon icon={meta.icon} />
            <Stack direction="column">
              {meta.label}
              <Text tone="muted" size="xs">
                {meta.hint}
              </Text>
            </Stack>
          </DropdownMenuItem>
        );
      })}
    </>
  );
}

/** The step types, to insert one at `at`; the child is the trigger. */
export function AddStepMenu({
  at,
  children,
}: {
  at: Pick<Position, "ref" | "index">;
  children: React.ReactNode;
}) {
  const { insert } = useEscalationEditor();
  const added = useRef<string | null>(null);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        align="center"
        // focus follows the new step, not the "+" it came from
        onCloseAutoFocus={(event) => {
          const id = added.current;
          added.current = null;
          if (!id) return;
          event.preventDefault();
          document
            .querySelector<HTMLElement>(
              `.react-flow__node[data-id="${CSS.escape(id)}"] button`,
            )
            ?.focus();
        }}
      >
        <StepTypeItems
          onPick={(type) => {
            added.current = insert(at.ref, at.index, type);
          }}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Add around, move or delete a step. */
export function StepMenu({ step, at }: { step: Step; at: Position }) {
  const { insert, move, remove } = useEscalationEditor();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <PanelIconButton label="Step actions" icon={More} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Add step above</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <StepTypeItems onPick={(type) => insert(at.ref, at.index, type)} />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Add step below</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <StepTypeItems
              onPick={(type) => insert(at.ref, at.index + 1, type)}
            />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={at.index === 0}
          onSelect={() => move(step.id, -1)}
        >
          Move up
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={at.index === at.count - 1}
          onSelect={() => move(step.id, 1)}
        >
          Move down
        </DropdownMenuItem>
        {/* a list of steps never goes empty: the engine rejects it */}
        {at.count > 1 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => remove(step.id)}
            >
              Delete step
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
