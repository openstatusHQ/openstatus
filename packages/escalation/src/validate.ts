import { assertNever } from "./errors";
import { hasOwn } from "./path";
import {
  type Condition,
  type EscalationPathDefinition,
  type EscalationStep,
  KNOWN_SEVERITIES,
  MAX_NESTING_DEPTH,
  MAX_REPEAT_ITERATIONS,
  MAX_TOTAL_NODES,
  MAX_TRIGGERS,
  NODE_ID_REGEX,
  NUMERIC_ONLY_OPS,
  VALID_PATH_ROOTS,
  type WorkingHoursDefinition,
  type WorkingHoursRef,
  validateFieldOperatorValue,
} from "./schema";
import { extractTemplatePaths } from "./template";
import {
  isValidClockTime,
  isValidTimeZone,
  parseClockMinutes,
  tryParseDurationSeconds,
} from "./time";

export type ValidationIssue = {
  code: string;
  message: string;
  nodeId?: string;
  path?: string;
};

export type ValidationResult = {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
};

const VALID_ROOT_SET = new Set<string>(VALID_PATH_ROOTS);
const KNOWN_SEVERITY_SET = new Set<string>(KNOWN_SEVERITIES);

/** Resolves a working-hours ref using hasOwn so prototype keys never match. */
export function resolveWorkingHoursRef(
  definition: Pick<EscalationPathDefinition, "timezone" | "workingHours">,
  ref: WorkingHoursRef,
): { definition: WorkingHoursDefinition; timeZone: string } | null {
  const wh =
    typeof ref === "string"
      ? definition.workingHours && hasOwn(definition.workingHours, ref)
        ? definition.workingHours[ref]
        : undefined
      : ref;
  if (!wh) return null;
  const timeZone = wh.timezone ?? definition.timezone;
  if (!timeZone) return null;
  return { definition: wh, timeZone };
}

function validateWorkingHoursDefinition(
  wh: WorkingHoursDefinition,
  rootTimezone: string | undefined,
  location: string,
  errors: ValidationIssue[],
  nodeId?: string,
): void {
  const effectiveTimezone = wh.timezone ?? rootTimezone;
  if (!effectiveTimezone) {
    errors.push({
      code: "missing_timezone",
      message: `${location} omits timezone and no root definition.timezone is set`,
      ...(nodeId ? { nodeId } : {}),
    });
  } else if (!isValidTimeZone(effectiveTimezone)) {
    errors.push({
      code: "invalid_timezone",
      message: `${location} has invalid IANA timezone "${effectiveTimezone}"`,
      ...(nodeId ? { nodeId } : {}),
    });
  }

  if (!Array.isArray(wh.windows) || wh.windows.length === 0) {
    errors.push({
      code: "empty_windows",
      message: `${location} must include at least one working-hours window`,
      ...(nodeId ? { nodeId } : {}),
    });
    return;
  }

  for (const [index, window] of wh.windows.entries()) {
    const winLoc = `${location}.windows[${index}]`;
    if (!Array.isArray(window.days) || window.days.length === 0) {
      errors.push({
        code: "empty_window_days",
        message: `${winLoc} must include at least one weekday`,
        ...(nodeId ? { nodeId } : {}),
      });
    }
    const startValid = isValidClockTime(window.start);
    const endValid = isValidClockTime(window.end);
    if (!startValid) {
      errors.push({
        code: "invalid_clock_time",
        message: `${winLoc}.start "${window.start}" must be strict 24h HH:MM (00:00..23:59)`,
        ...(nodeId ? { nodeId } : {}),
      });
    }
    if (!endValid) {
      errors.push({
        code: "invalid_clock_time",
        message: `${winLoc}.end "${window.end}" must be strict 24h HH:MM (00:00..23:59)`,
        ...(nodeId ? { nodeId } : {}),
      });
    }
    if (
      startValid &&
      endValid &&
      parseClockMinutes(window.start) === parseClockMinutes(window.end)
    ) {
      errors.push({
        code: "invalid_window",
        message: `${winLoc} has start === end ("${window.start}"), which is ambiguous (0h vs 24h)`,
        ...(nodeId ? { nodeId } : {}),
      });
    }
  }
}

function validateWorkingHoursReference(
  ref: WorkingHoursRef,
  definition: EscalationPathDefinition,
  location: string,
  errors: ValidationIssue[],
  nodeId?: string,
): void {
  if (typeof ref === "string") {
    if (!definition.workingHours || !hasOwn(definition.workingHours, ref)) {
      errors.push({
        code: "unknown_working_hours",
        message: `${location} references unknown workingHours key "${ref}"`,
        ...(nodeId ? { nodeId } : {}),
      });
    }
    return;
  }
  validateWorkingHoursDefinition(
    ref,
    definition.timezone,
    location,
    errors,
    nodeId,
  );
}

function validatePathExpression(
  path: string,
  inLoop: boolean,
  location: string,
  errors: ValidationIssue[],
  nodeId?: string,
  isTrigger = false,
): void {
  const trimmed = path.trim();
  const root = trimmed.split(".")[0] ?? "";
  if (!VALID_ROOT_SET.has(root)) {
    errors.push({
      code: "invalid_path_root",
      message: `${location} references unknown root "${root}". Valid roots: ${VALID_PATH_ROOTS.join(", ")}. Did you mean "attributes.${trimmed}"?`,
      path: trimmed,
      ...(nodeId ? { nodeId } : {}),
    });
    return;
  }

  if (isTrigger && (root === "loop" || root === "elapsedSeconds")) {
    errors.push({
      code: "invalid_trigger_path",
      message: `${location} cannot reference "${trimmed}" inside a trigger condition`,
      path: trimmed,
      ...(nodeId ? { nodeId } : {}),
    });
    return;
  }

  if (root === "loop" && !inLoop) {
    errors.push({
      code: "loop_path_out_of_scope",
      message: `${location} references "${trimmed}" outside a repeat body (loop.* is only available inside repeat.steps)`,
      path: trimmed,
      ...(nodeId ? { nodeId } : {}),
    });
  }
}

function validateCondition(
  condition: Condition,
  definition: EscalationPathDefinition,
  inLoop: boolean,
  location: string,
  errors: ValidationIssue[],
  warnings: ValidationIssue[],
  nodeId?: string,
  isTrigger = false,
): void {
  switch (condition.type) {
    case "all":
    case "any":
      if (condition.conditions.length === 0) {
        errors.push({
          code: "empty_condition_group",
          message: `${location} (${condition.type}) must contain at least one condition`,
          ...(nodeId ? { nodeId } : {}),
        });
      }
      for (const [index, child] of condition.conditions.entries()) {
        validateCondition(
          child,
          definition,
          inLoop,
          `${location}.conditions[${index}]`,
          errors,
          warnings,
          nodeId,
          isTrigger,
        );
      }
      break;
    case "not":
      validateCondition(
        condition.condition,
        definition,
        inLoop,
        `${location}.condition`,
        errors,
        warnings,
        nodeId,
        isTrigger,
      );
      break;
    case "working_hours":
      validateWorkingHoursReference(
        condition.workingHours,
        definition,
        `${location}.workingHours`,
        errors,
        nodeId,
      );
      break;
    case "field": {
      const opError = validateFieldOperatorValue({
        op: condition.op,
        value: condition.value,
        caseInsensitive: condition.caseInsensitive,
      });
      if (opError) {
        errors.push({
          code: "invalid_field_operator_value",
          message: `${location}: ${opError}`,
          path: condition.path,
          ...(nodeId ? { nodeId } : {}),
        });
      }

      const trimmedPath = condition.path.trim();
      validatePathExpression(
        trimmedPath,
        inLoop,
        `${location}.path`,
        errors,
        nodeId,
        isTrigger,
      );

      if (trimmedPath === "severity" || trimmedPath === "trigger.severity") {
        if (NUMERIC_ONLY_OPS.has(condition.op)) {
          errors.push({
            code: "numeric_op_on_severity",
            message: `${location} uses numeric operator "${condition.op}" on string field "${trimmedPath}". Use op: "in" (e.g. ["critical", "major"]) or "eq" instead`,
            path: trimmedPath,
            ...(nodeId ? { nodeId } : {}),
          });
        } else {
          const values = Array.isArray(condition.value)
            ? condition.value
            : condition.value !== undefined
              ? [condition.value]
              : [];
          for (const val of values) {
            if (typeof val === "string" && !KNOWN_SEVERITY_SET.has(val)) {
              warnings.push({
                code: "unknown_severity_literal",
                message: `${location} compares "${trimmedPath}" against "${val}", which is outside ${KNOWN_SEVERITIES.join(" | ")}`,
                path: trimmedPath,
                ...(nodeId ? { nodeId } : {}),
              });
            }
          }
        }
      }
      break;
    }
    case "schedule": {
      const stubOutcome =
        condition.predicate === "no_oncall" ? "true" : "false";
      warnings.push({
        code: "deferred_condition_type",
        message: `${location} uses schedule condition (#${condition.scheduleId}, ${condition.predicate}), which evaluates to ${stubOutcome} under the empty v1 stub`,
        ...(nodeId ? { nodeId } : {}),
      });
      break;
    }
    default:
      assertNever(condition, "Unknown condition type");
  }
}

// wait_until can be a 0s no-op and repeat.stopWhen runs before iteration 1, so neither guarantees a wait.
function guaranteesWaitOrEnd(steps: readonly EscalationStep[]): boolean {
  for (const step of steps) {
    switch (step.type) {
      case "wait":
        return true;
      case "end":
        return true;
      case "branch": {
        if (!step.else || step.else.length === 0) break;
        const allCasesSafe = step.cases.every((c) =>
          guaranteesWaitOrEnd(c.then),
        );
        const elseSafe = guaranteesWaitOrEnd(step.else);
        if (allCasesSafe && elseSafe) return true;
        break;
      }
      case "repeat":
        if (
          !step.stopWhen &&
          step.steps.length > 0 &&
          guaranteesWaitOrEnd(step.steps)
        ) {
          return true;
        }
        break;
      case "notify":
      case "wait_until":
        break;
      default:
        assertNever(step, "Unknown escalation step type");
    }
  }
  return false;
}

/**
 * Whether the run is over once this step is done, whatever the alert: an end,
 * or a branch or repeat that reaches one on every path.
 */
function alwaysEnds(step: EscalationStep, depth: number): boolean {
  // deeper than a path may nest: walkSteps reports it, so this need not look
  if (depth > MAX_NESTING_DEPTH) return false;
  const ends = (s: EscalationStep) => alwaysEnds(s, depth + 1);
  switch (step.type) {
    case "end":
      return true;
    case "branch":
      // without an else, an alert no case matches carries on
      return (
        Array.isArray(step.else) &&
        step.else.some(ends) &&
        Array.isArray(step.cases) &&
        step.cases.every((c) => Array.isArray(c.then) && c.then.some(ends))
      );
    case "repeat":
      // a stopWhen that already holds skips every round
      return (
        !step.stopWhen && Array.isArray(step.steps) && step.steps.some(ends)
      );
    case "notify":
    case "wait":
    case "wait_until":
      return false;
    default:
      return assertNever(step, "Unknown escalation step type");
  }
}

function validateId(
  id: string | undefined,
  location: string,
  seenIds: Set<string>,
  errors: ValidationIssue[],
): void {
  if (!id) return;
  if (!NODE_ID_REGEX.test(id)) {
    errors.push({
      code: "invalid_id",
      message: `${location} id "${id}" must match /^[a-z0-9][a-z0-9_-]{0,63}$/`,
      nodeId: id,
    });
    return;
  }
  if (seenIds.has(id)) {
    errors.push({
      code: "duplicate_id",
      message: `${location} duplicates existing id "${id}"`,
      nodeId: id,
    });
    return;
  }
  seenIds.add(id);
}

export function validateEscalationPath(
  definition: EscalationPathDefinition,
): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const seenIds = new Set<string>();
  let totalNodes = 0;

  if (definition.timezone !== undefined) {
    if (!isValidTimeZone(definition.timezone)) {
      errors.push({
        code: "invalid_timezone",
        message: `Root timezone "${definition.timezone}" is not a valid IANA timezone`,
      });
    }
  }

  if (definition.workingHours) {
    for (const [key, wh] of Object.entries(definition.workingHours)) {
      if (!NODE_ID_REGEX.test(key)) {
        errors.push({
          code: "invalid_working_hours_key",
          message: `workingHours key "${key}" must match /^[a-z0-9][a-z0-9_-]{0,63}$/`,
        });
      }
      validateWorkingHoursDefinition(
        wh,
        definition.timezone,
        `workingHours.${key}`,
        errors,
      );
    }
  }

  if (definition.triggers) {
    if (definition.triggers.length > MAX_TRIGGERS) {
      errors.push({
        code: "max_triggers_exceeded",
        message: `Escalation path has ${definition.triggers.length} triggers, exceeding maximum of ${MAX_TRIGGERS}`,
      });
    }
    const seenTriggerIds = new Set<string>();
    for (const [index, trigger] of definition.triggers.entries()) {
      const loc = `triggers[${index}]`;
      if (trigger.id) {
        if (!NODE_ID_REGEX.test(trigger.id)) {
          errors.push({
            code: "invalid_trigger_id",
            message: `${loc} id "${trigger.id}" must match /^[a-z0-9][a-z0-9_-]{0,63}$/`,
            nodeId: trigger.id,
          });
        } else if (seenTriggerIds.has(trigger.id)) {
          errors.push({
            code: "duplicate_trigger_id",
            message: `${loc} duplicates existing trigger id "${trigger.id}"`,
            nodeId: trigger.id,
          });
        } else {
          seenTriggerIds.add(trigger.id);
        }
      }
      if (trigger.sourceIds) {
        const seenSources = new Set<number>();
        for (const sourceId of trigger.sourceIds) {
          if (seenSources.has(sourceId)) {
            warnings.push({
              code: "duplicate_trigger_source_id",
              message: `${loc}.sourceIds contains duplicate id ${sourceId}`,
              ...(trigger.id ? { nodeId: trigger.id } : {}),
            });
          }
          seenSources.add(sourceId);
        }
      }
      if (trigger.sourceKinds) {
        const seenKinds = new Set<string>();
        for (const kind of trigger.sourceKinds) {
          const normalized = kind.toLowerCase();
          if (seenKinds.has(normalized)) {
            warnings.push({
              code: "duplicate_trigger_source_kind",
              message: `${loc}.sourceKinds contains duplicate kind "${kind}"`,
              ...(trigger.id ? { nodeId: trigger.id } : {}),
            });
          }
          seenKinds.add(normalized);
        }
      }
      if (trigger.where) {
        validateCondition(
          trigger.where,
          definition,
          false,
          `${loc}.where`,
          errors,
          warnings,
          trigger.id,
          true,
        );
      }
    }
  }

  if (!Array.isArray(definition.steps) || definition.steps.length === 0) {
    errors.push({
      code: "empty_steps",
      message: "Escalation path must contain at least one step",
    });
  }

  const walkSteps = (
    steps: readonly EscalationStep[],
    depth: number,
    inLoop: boolean,
    locationPrefix: string,
  ): void => {
    if (depth > MAX_NESTING_DEPTH) {
      errors.push({
        code: "max_depth_exceeded",
        message: `${locationPrefix} exceeds maximum nesting depth of ${MAX_NESTING_DEPTH}`,
      });
      return;
    }

    let seenUnconditionalEnd = false;
    for (const [index, step] of steps.entries()) {
      totalNodes += 1;
      const loc = `${locationPrefix}[${index}]`;
      const nodeId = step.id;

      if (seenUnconditionalEnd) {
        warnings.push({
          code: "unreachable_step",
          message: `${loc} is unreachable: every path before it ends the escalation`,
          ...(nodeId ? { nodeId } : {}),
        });
      }

      validateId(step.id, loc, seenIds, errors);

      switch (step.type) {
        case "notify": {
          if (!Array.isArray(step.targets) || step.targets.length === 0) {
            errors.push({
              code: "empty_targets",
              message: `${loc} notify step must have at least one target`,
              ...(nodeId ? { nodeId } : {}),
            });
          } else {
            for (const [tIndex, target] of step.targets.entries()) {
              if (
                target.type === "schedule" ||
                (target.type === "user" && (target.method ?? "push") !== "push")
              ) {
                warnings.push({
                  code: "deferred_target_type",
                  message: `${loc}.targets[${tIndex}] uses "${target.type}" target, which is deferred until v2 and skipped in v1`,
                  ...(nodeId ? { nodeId } : {}),
                });
              }
            }
          }
          if (step.title) {
            for (const tplPath of extractTemplatePaths(step.title)) {
              validatePathExpression(
                tplPath,
                inLoop,
                `${loc}.title`,
                errors,
                nodeId,
              );
            }
          }
          if (step.message) {
            for (const tplPath of extractTemplatePaths(step.message)) {
              validatePathExpression(
                tplPath,
                inLoop,
                `${loc}.message`,
                errors,
                nodeId,
              );
            }
          }
          break;
        }
        case "wait": {
          if (tryParseDurationSeconds(step.duration) === null) {
            errors.push({
              code: "invalid_duration",
              message: `${loc}.duration "${step.duration}" must match /^(\\d+[smhd])+$/ summing to 1..604800 seconds ("1s" to "7d")`,
              ...(nodeId ? { nodeId } : {}),
            });
          }
          break;
        }
        case "wait_until": {
          validateWorkingHoursReference(
            step.workingHours,
            definition,
            `${loc}.workingHours`,
            errors,
            nodeId,
          );
          if (
            step.maxWait !== undefined &&
            tryParseDurationSeconds(step.maxWait) === null
          ) {
            errors.push({
              code: "invalid_duration",
              message: `${loc}.maxWait "${step.maxWait}" must match /^(\\d+[smhd])+$/ summing to 1..604800 seconds ("1s" to "7d")`,
              ...(nodeId ? { nodeId } : {}),
            });
          }
          break;
        }
        case "branch": {
          if (!Array.isArray(step.cases) || step.cases.length === 0) {
            errors.push({
              code: "empty_cases",
              message: `${loc} branch step must have at least one case`,
              ...(nodeId ? { nodeId } : {}),
            });
          } else {
            for (const [cIndex, branchCase] of step.cases.entries()) {
              const caseLoc = `${loc}.cases[${cIndex}]`;
              validateId(branchCase.id, caseLoc, seenIds, errors);
              validateCondition(
                branchCase.when,
                definition,
                inLoop,
                `${caseLoc}.when`,
                errors,
                warnings,
                branchCase.id ?? nodeId,
              );
              if (branchCase.then.length === 0) {
                errors.push({
                  code: "empty_case_then",
                  message: `${caseLoc}.then must contain at least one step`,
                  ...(branchCase.id || nodeId
                    ? { nodeId: branchCase.id ?? nodeId }
                    : {}),
                });
              } else {
                walkSteps(
                  branchCase.then,
                  depth + 1,
                  inLoop,
                  `${caseLoc}.then`,
                );
              }
            }
          }
          if (step.else && step.else.length > 0) {
            walkSteps(step.else, depth + 1, inLoop, `${loc}.else`);
          }
          break;
        }
        case "repeat": {
          if (
            !Number.isInteger(step.maxIterations) ||
            step.maxIterations < 1 ||
            step.maxIterations > MAX_REPEAT_ITERATIONS
          ) {
            errors.push({
              code: "invalid_repeat_max_iterations",
              message: `${loc}.maxIterations must be an integer between 1 and ${MAX_REPEAT_ITERATIONS}`,
              ...(nodeId ? { nodeId } : {}),
            });
          }
          // stopWhen runs in the ENCLOSING loop context (before iter 1 and between iters).
          if (step.stopWhen) {
            validateCondition(
              step.stopWhen,
              definition,
              inLoop,
              `${loc}.stopWhen`,
              errors,
              warnings,
              nodeId,
            );
          }
          if (!Array.isArray(step.steps) || step.steps.length === 0) {
            errors.push({
              code: "empty_repeat_steps",
              message: `${loc}.steps must contain at least one step`,
              ...(nodeId ? { nodeId } : {}),
            });
          } else {
            if (!guaranteesWaitOrEnd(step.steps)) {
              errors.push({
                code: "repeat_missing_guaranteed_wait",
                message: `${loc} repeat body must guarantee at least one fixed wait (or end) on every execution path`,
                ...(nodeId ? { nodeId } : {}),
              });
            }
            walkSteps(step.steps, depth + 1, true, `${loc}.steps`);
          }
          break;
        }
        case "end":
          break;
        default:
          assertNever(step, "Unknown escalation step type");
      }
      if (alwaysEnds(step, depth)) seenUnconditionalEnd = true;
    }
  };

  if (Array.isArray(definition.steps) && definition.steps.length > 0) {
    walkSteps(definition.steps, 1, false, "steps");
  }

  if (totalNodes > MAX_TOTAL_NODES) {
    errors.push({
      code: "max_nodes_exceeded",
      message: `Escalation path has ${totalNodes} steps, exceeding maximum of ${MAX_TOTAL_NODES}`,
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
