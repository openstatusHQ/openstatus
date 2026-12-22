import type { ScheduleResolution, ScheduleResolver } from "./conditions";
import { createInitialState } from "./cursor";
import { type NotifyIntent, type TraceEntry, advanceRun } from "./interpreter";
import { normalizeEscalationPath } from "./normalize";
import type {
  EscalationPathDefinition,
  LiveRunState,
  TriggerContext,
} from "./schema";

export type SimulationLiveStateChange = {
  atSeconds: number;
  severity?: string;
  liveAttributes?: Record<string, unknown>;
};

export type SimulationScenario = {
  trigger: TriggerContext;
  startAt: string;
  acknowledgeAtSeconds?: number;
  resolveAtSeconds?: number;
  liveStateChanges?: SimulationLiveStateChange[];
  scheduleResponses?: Record<number, ScheduleResolution>;
  maxVirtualSeconds?: number;
};

export type SimulatedNotification = NotifyIntent & {
  atSeconds: number;
  at: string;
};

export type SimulatedTraceEntry = TraceEntry & {
  atSeconds: number;
  at: string;
};

export type SimulationResult = {
  outcome:
    | "completed"
    | "acknowledged"
    | "resolved"
    | "failed"
    | "max_time_exceeded";
  reason: string;
  totalVirtualSeconds: number;
  acknowledgedAtSeconds: number | null;
  resolvedAtSeconds: number | null;
  notifications: SimulatedNotification[];
  trace: SimulatedTraceEntry[];
};

const DEFAULT_MAX_VIRTUAL_SECONDS = 30 * 86_400; // 30 days
const DEFAULT_MAX_SIMULATION_TICKS = 500;

/**
 * Pure virtual-clock dry-run simulator. Runs `advanceRun` deterministically
 * over an advancing virtual clock with zero I/O and zero drift on
 * `elapsedSeconds`.
 */
export async function simulateEscalationPath(
  definition: EscalationPathDefinition,
  scenario: SimulationScenario,
): Promise<SimulationResult> {
  const normalized = normalizeEscalationPath(definition);
  const startMs = Date.parse(scenario.startAt);
  const maxVirtualSeconds =
    scenario.maxVirtualSeconds ?? DEFAULT_MAX_VIRTUAL_SECONDS;

  const scheduleResolver: ScheduleResolver = {
    async resolveSchedule(scheduleId) {
      return (
        scenario.scheduleResponses?.[scheduleId] ?? {
          onCallUserIds: [],
          hasOverride: false,
        }
      );
    },
  };

  const pendingChanges = [...(scenario.liveStateChanges ?? [])].sort(
    (a, b) => a.atSeconds - b.atSeconds,
  );
  let changeIndex = 0;
  const liveState: LiveRunState = {
    severity: scenario.trigger.severity,
    liveAttributes: {},
  };

  const applyChangesUpTo = (seconds: number): void => {
    while (changeIndex < pendingChanges.length) {
      const change = pendingChanges[changeIndex];
      if (!change || change.atSeconds > seconds) break;
      if (change.severity !== undefined) {
        liveState.severity = change.severity;
      }
      if (change.liveAttributes) {
        Object.assign(liveState.liveAttributes, change.liveAttributes);
      }
      changeIndex += 1;
    }
  };

  let state = createInitialState();
  let virtualSeconds = 0;
  const notifications: SimulatedNotification[] = [];
  const trace: SimulatedTraceEntry[] = [];

  const atIso = (seconds: number) =>
    new Date(startMs + seconds * 1000).toISOString();

  for (let tick = 0; tick < DEFAULT_MAX_SIMULATION_TICKS; tick += 1) {
    applyChangesUpTo(virtualSeconds);

    if (
      scenario.acknowledgeAtSeconds !== undefined &&
      virtualSeconds >= scenario.acknowledgeAtSeconds
    ) {
      const ackAt = scenario.acknowledgeAtSeconds;
      if (
        scenario.resolveAtSeconds !== undefined &&
        scenario.resolveAtSeconds >= ackAt
      ) {
        return {
          outcome: "resolved",
          reason: `Acknowledged at ${ackAt}s and resolved at ${scenario.resolveAtSeconds}s`,
          totalVirtualSeconds: scenario.resolveAtSeconds,
          acknowledgedAtSeconds: ackAt,
          resolvedAtSeconds: scenario.resolveAtSeconds,
          notifications,
          trace,
        };
      }
      return {
        outcome: "acknowledged",
        reason: `Acknowledged at ${ackAt}s`,
        totalVirtualSeconds: ackAt,
        acknowledgedAtSeconds: ackAt,
        resolvedAtSeconds: null,
        notifications,
        trace,
      };
    }

    if (
      scenario.resolveAtSeconds !== undefined &&
      virtualSeconds >= scenario.resolveAtSeconds
    ) {
      return {
        outcome: "resolved",
        reason: `Resolved at ${scenario.resolveAtSeconds}s`,
        totalVirtualSeconds: scenario.resolveAtSeconds,
        acknowledgedAtSeconds: null,
        resolvedAtSeconds: scenario.resolveAtSeconds,
        notifications,
        trace,
      };
    }

    const res = await advanceRun(
      normalized,
      state,
      {
        trigger: scenario.trigger,
        liveState: {
          severity: liveState.severity,
          liveAttributes: { ...liveState.liveAttributes },
        },
        runStartedAt: scenario.startAt,
        now: new Date(startMs + virtualSeconds * 1000),
      },
      { scheduleResolver },
    );

    const timestamp = atIso(virtualSeconds);
    for (const intent of res.intents) {
      notifications.push({
        ...intent,
        atSeconds: virtualSeconds,
        at: timestamp,
      });
    }
    for (const entry of res.trace) {
      trace.push({ ...entry, atSeconds: virtualSeconds, at: timestamp });
    }

    state = res.nextState;

    if (res.outcome === "completed") {
      return {
        outcome: "completed",
        reason: res.reason,
        totalVirtualSeconds: virtualSeconds,
        acknowledgedAtSeconds: null,
        resolvedAtSeconds: null,
        notifications,
        trace,
      };
    }

    if (res.outcome === "failed") {
      return {
        outcome: "failed",
        reason: res.error,
        totalVirtualSeconds: virtualSeconds,
        acknowledgedAtSeconds: null,
        resolvedAtSeconds: null,
        notifications,
        trace,
      };
    }

    const nextSeconds = virtualSeconds + res.waitSeconds;

    // Halt during the wait if acknowledge or resolve arrives before waking up.
    const ackAt = scenario.acknowledgeAtSeconds;
    const resAt = scenario.resolveAtSeconds;
    const ackHits = ackAt !== undefined && ackAt < nextSeconds;
    const resolveHits = resAt !== undefined && resAt < nextSeconds;

    if (ackHits && (!resolveHits || ackAt <= resAt)) {
      if (resAt !== undefined && resAt >= ackAt) {
        return {
          outcome: "resolved",
          reason: `Acknowledged at ${ackAt}s and resolved at ${resAt}s`,
          totalVirtualSeconds: resAt,
          acknowledgedAtSeconds: ackAt,
          resolvedAtSeconds: resAt,
          notifications,
          trace,
        };
      }
      return {
        outcome: "acknowledged",
        reason: `Acknowledged at ${ackAt}s`,
        totalVirtualSeconds: ackAt,
        acknowledgedAtSeconds: ackAt,
        resolvedAtSeconds: null,
        notifications,
        trace,
      };
    }

    if (resolveHits) {
      return {
        outcome: "resolved",
        reason: `Resolved at ${resAt}s`,
        totalVirtualSeconds: resAt,
        acknowledgedAtSeconds: null,
        resolvedAtSeconds: resAt,
        notifications,
        trace,
      };
    }

    if (nextSeconds > maxVirtualSeconds) {
      return {
        outcome: "max_time_exceeded",
        reason: `Simulation exceeded maxVirtualSeconds (${maxVirtualSeconds}s)`,
        totalVirtualSeconds: virtualSeconds,
        acknowledgedAtSeconds: null,
        resolvedAtSeconds: null,
        notifications,
        trace,
      };
    }

    virtualSeconds = nextSeconds;
  }

  return {
    outcome: "max_time_exceeded",
    reason: `Simulation exceeded max ticks (${DEFAULT_MAX_SIMULATION_TICKS})`,
    totalVirtualSeconds: virtualSeconds,
    acknowledgedAtSeconds: null,
    resolvedAtSeconds: null,
    notifications,
    trace,
  };
}
