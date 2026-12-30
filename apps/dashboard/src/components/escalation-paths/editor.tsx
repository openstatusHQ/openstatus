"use client";

import type { Condition } from "@openstatus/escalation";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useAppPanel } from "@/components/content/layout/app-panel";
import { useHydrated } from "@/hooks/use-hydrated";
import {
  type HoursWindow,
  type Draft,
  type Issue,
  type ListRef,
  type Step,
  type StepType,
  type TriggerMode,
  addCase,
  addHoursWindow,
  draftIssues,
  insertStep,
  moveStep,
  newStep,
  removeCase,
  removeHoursWindow,
  removeStep,
  setElse,
  setHoursTimezone,
  setHoursWindow,
  setTrigger,
  stepOffsets,
  updateCase,
  updateStep,
  usesAdvanced,
} from "@/lib/escalation-path/draft";

export type Channel = { id: number; name: string; provider: string };
export type Source = { id: number; name: string };

type Kept = { version: number; draft: Draft };

/** A draft kept for this tab, so Back, a reload or a link do not lose it. */
function readKept(key: string): Kept | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(key) ?? "null") as Kept;
    return kept &&
      typeof kept.version === "number" &&
      Array.isArray(kept.draft?.steps)
      ? kept
      : null;
  } catch {
    return null;
  }
}

/**
 * Drops the kept draft once `snapshot` is saved, unless it was edited since.
 * Called by the save itself, which can finish after the editor is gone: the
 * draft would otherwise come back as unsaved, on a version it no longer has.
 */
export function forgetKept(key: string, snapshot: Draft) {
  try {
    const kept = readKept(key);
    if (kept && JSON.stringify(kept.draft) === JSON.stringify(snapshot)) {
      sessionStorage.removeItem(key);
    }
  } catch {
    // no storage: nothing was kept
  }
}

function useEditorState(
  storageKey: string,
  initial: Draft,
  version: number,
  channels: Channel[],
  sources: Source[],
) {
  const [draft, setDraft] = useState(initial);
  // what the draft is compared against: the saved definition
  const [baseline, setBaseline] = useState(initial);
  const [seen, setSeen] = useState(initial);
  const [resets, setResets] = useState(0);
  // the server has a new definition: it is what a discard goes back to, and
  // what the draft becomes unless there are edits to keep
  if (seen !== initial) {
    setSeen(initial);
    setBaseline(initial);
    if (draft === baseline) {
      setDraft(initial);
      setResets((n) => n + 1);
    }
  }
  // the version the draft was edited from. A clean draft follows the server;
  // a dirty one keeps its own, so a refetch cannot pass for having seen it
  const [base, setBase] = useState(version);
  if (draft === baseline && base !== version) setBase(version);
  // unsaved edits are kept per tab and put back when the page is opened
  // again (Back, a reload). They keep the version they were made from, so a
  // path that changed meanwhile is still caught as a conflict on save
  const [restored, setRestored] = useState(false);
  // read once, after hydration: the server has no storage to render from
  const hydrated = useHydrated();
  const [read, setRead] = useState(false);
  useEffect(() => {
    // not before the read above: it would wipe what is about to be restored
    if (!read) return;
    try {
      if (draft === baseline) sessionStorage.removeItem(storageKey);
      else {
        sessionStorage.setItem(
          storageKey,
          JSON.stringify({ version: base, draft } satisfies Kept),
        );
      }
    } catch {
      // storage is full or off: the draft is then only as safe as the tab
    }
  }, [storageKey, read, draft, baseline, base]);
  // on from the start for a path that already uses what it shows
  const [advanced, setAdvanced] = useState(() => usesAdvanced(initial));
  if (hydrated && !read) {
    setRead(true);
    const kept = readKept(storageKey);
    // a draft that is what is saved has nothing unsaved in it: its save went
    // through after the page was left. The effect below drops it
    if (kept && JSON.stringify(kept.draft) !== JSON.stringify(initial)) {
      setDraft(kept.draft);
      setBase(kept.version);
      setResets((n) => n + 1);
      setRestored(true);
      // its controls must show for what the draft already uses
      if (usesAdvanced(kept.draft)) setAdvanced(true);
    }
  }
  const [picked, setSelected] = useState<string | null>(null);
  const panel = useAppPanel();
  // closing the panel drops the selection, so reopening it shows the path
  const [wasOpen, setWasOpen] = useState(panel.open);
  if (wasOpen !== panel.open) {
    setWasOpen(panel.open);
    if (!panel.open) setSelected(null);
  }
  const selected = panel.open ? picked : null;
  // Escape drops the selection unless a menu, a list or a dialog is open to
  // take the key (the sheet below xl closes itself), and hands focus back to
  // what was selected: its form is about to unmount. Asked before the key
  // reaches them, because a tooltip takes Escape too and must not hold it
  useEffect(() => {
    if (!selected) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // a field outside the panel (the path's name) uses Escape itself
      const target = event.target as HTMLElement | null;
      if (
        target?.matches("input, textarea, [contenteditable]") &&
        !target.closest('[data-slot="app-panel-content"]')
      ) {
        return;
      }
      if (
        document.querySelector('[role="menu"],[role="listbox"],[role="dialog"]')
      ) {
        return;
      }
      setSelected(null);
      document
        .querySelector<HTMLElement>('[data-slot^="flow-"][aria-pressed="true"]')
        ?.focus();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [selected]);

  // what the draft is now, for a callback that outlives the render it came from
  const live = useRef(draft);
  useEffect(() => {
    live.current = draft;
  }, [draft]);

  const derived = useMemo(() => {
    const issues = draftIssues(draft);
    const byNode = new Map<string, Issue[]>();
    for (const issue of issues) {
      if (!issue.nodeId) continue;
      byNode.set(issue.nodeId, [...(byNode.get(issue.nodeId) ?? []), issue]);
    }
    return { issues, byNode, times: stepOffsets(draft) };
  }, [draft]);

  const names = useMemo(
    () => new Map(channels.map((c) => [c.id, c])),
    [channels],
  );

  return {
    draft,
    dirty: draft !== baseline,
    /** Bumped when the draft is replaced, for fields that hold their own text. */
    resets,
    /** The draft was put back from an earlier visit in this tab; cleared once told. */
    restored,
    acknowledgeRestored: () => setRestored(false),
    /** What a save sends as the version it replaces. */
    baseVersion: base,
    /** After a save: edits made since `snapshot` was sent stay unsaved. */
    saved: (snapshot: Draft, saved: number) => {
      setBaseline(snapshot);
      setBase(saved);
    },
    /**
     * After a conflict: the next save knowingly replaces `latest`. Only for
     * the draft that conflicted: one discarded or edited while `latest` was
     * fetched has not seen it, and must meet the conflict itself.
     */
    rebase: (conflicted: Draft, latest: number) => {
      if (live.current === conflicted) setBase(latest);
    },
    ...derived,
    channels,
    sources,
    /** Shows the step types and fields most paths do not need. */
    advanced,
    setAdvanced,
    setTrigger: (mode: TriggerMode, sourceIds: number[]) =>
      setDraft((d) => setTrigger(d, mode, sourceIds)),
    channel: (id: number) => names.get(id),
    channelName: (id: number) =>
      names.get(id)?.name ?? `Deleted channel #${id}`,
    selected,
    select: (id: string | null) => {
      setSelected(id);
      // below xl the panel is a sheet: selecting a step opens it
      if (id && !panel.open) panel.toggle();
    },
    /** Discards the draft; returns what it went back to, for `restore`. */
    reset: () => {
      setDraft(baseline);
      setResets((n) => n + 1);
      return baseline;
    },
    /** Puts back a discarded draft, unless it was edited since: `from` is what the discard left. */
    restore: (discarded: Draft, from: Draft) => {
      setDraft((d) => (d === from ? discarded : d));
      setResets((n) => n + 1);
    },
    update: (id: string, patch: (step: Step) => Step) =>
      setDraft((d) => updateStep(d, id, patch)),
    remove: (id: string) => {
      setSelected((current) => (current === id ? null : current));
      setDraft((d) => removeStep(d, id));
    },
    insert: (ref: ListRef, index: number, type: StepType) => {
      const step = newStep(type, draft);
      setDraft((d) => insertStep(d, ref, index, step));
      // a new step is the one to fill in next
      setSelected(step.id);
      if (!panel.open) panel.toggle();
      return step.id;
    },
    move: (id: string, by: -1 | 1) => setDraft((d) => moveStep(d, id, by)),
    updateCase: (branchId: string, caseId: string, when: Condition) =>
      setDraft((d) => updateCase(d, branchId, caseId, when)),
    addCase: (branchId: string) => setDraft((d) => addCase(d, branchId)),
    removeCase: (branchId: string, caseId: string) =>
      setDraft((d) => removeCase(d, branchId, caseId)),
    setHoursWindow: (
      name: string,
      index: number,
      patch: Partial<HoursWindow>,
    ) => setDraft((d) => setHoursWindow(d, name, index, patch)),
    setHoursTimezone: (name: string, timezone: string) =>
      setDraft((d) => setHoursTimezone(d, name, timezone)),
    addHoursWindow: (name: string) => setDraft((d) => addHoursWindow(d, name)),
    removeHoursWindow: (name: string, index: number) =>
      setDraft((d) => removeHoursWindow(d, name, index)),
    setElse: (branchId: string, on: boolean) =>
      setDraft((d) => setElse(d, branchId, on)),
  };
}

export type EscalationEditor = ReturnType<typeof useEditorState>;

const EditorContext = createContext<EscalationEditor | null>(null);

/** One draft of a path's definition, measured against the saved one. */
export function EscalationEditorProvider({
  storageKey,
  initial,
  version,
  channels,
  sources,
  children,
}: {
  /** Where this tab keeps unsaved edits: one key per path. */
  storageKey: string;
  initial: Draft;
  /** The saved version `initial` is. */
  version: number;
  channels: Channel[];
  sources: Source[];
  children: React.ReactNode;
}) {
  const editor = useEditorState(
    storageKey,
    initial,
    version,
    channels,
    sources,
  );
  return (
    <EditorContext.Provider value={editor}>{children}</EditorContext.Provider>
  );
}

export function useEscalationEditor() {
  const editor = useContext(EditorContext);
  if (!editor) {
    throw new Error("useEscalationEditor needs an EscalationEditorProvider");
  }
  return editor;
}
