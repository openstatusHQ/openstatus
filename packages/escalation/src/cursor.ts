export type ExecutionFrame =
  | { kind: "root"; nextIndex: number }
  | {
      kind: "branch";
      ownerStepId: string;
      branch: { kind: "matched"; caseId: string } | { kind: "else" };
      nextIndex: number;
    }
  | {
      kind: "repeat";
      ownerStepId: string;
      iteration: number;
      nextIndex: number;
    };

/** `escalation_run.step_seq` is the single source of truth for step sequence / CAS. */
export type ExecutionState = {
  frames: ExecutionFrame[];
  totalStepsExecuted: number;
};

export function createInitialState(): ExecutionState {
  return {
    frames: [{ kind: "root", nextIndex: 0 }],
    totalStepsExecuted: 0,
  };
}

export function cloneExecutionState(state: ExecutionState): ExecutionState {
  return {
    frames: state.frames.map((frame) => {
      switch (frame.kind) {
        case "root":
          return { ...frame };
        case "branch":
          return { ...frame, branch: { ...frame.branch } };
        case "repeat":
          return { ...frame };
      }
    }),
    totalStepsExecuted: state.totalStepsExecuted,
  };
}
