"use client";

import { useCookieState } from "@openstatus/ui/hooks/use-cookie-state";
import {
  Children,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import { flushSync } from "react-dom";

import { Note, NoteButtonClose } from "@/components/common/note/note";

// null outside a provider: a lone note then falls back to its own cookie
const DismissedNotesContext = createContext<{
  dismissed: string[];
  dismiss: (cookieKey: string) => void;
} | null>(null);

/** Dismissed `note_*` cookie keys, shared so a group sees a dismissal at once. */
export function DismissedNotesProvider({
  dismissed: seeded,
  children,
}: {
  // the server layout seeds this to avoid a flash before hydration
  dismissed: string[];
  children: React.ReactNode;
}) {
  const [dismissed, setDismissed] = useState(seeded);

  const dismiss = useCallback(
    (cookieKey: string) =>
      setDismissed((prev) =>
        prev.includes(cookieKey) ? prev : [...prev, cookieKey],
      ),
    [],
  );
  const value = useMemo(() => ({ dismissed, dismiss }), [dismissed, dismiss]);

  return (
    <DismissedNotesContext.Provider value={value}>
      {children}
    </DismissedNotesContext.Provider>
  );
}

/**
 * Runs `dismiss` and moves focus off the button it removes: to the close button
 * of the note that takes its place, or else to the page.
 */
function dismissKeepingFocus(button: HTMLElement, dismiss: () => void) {
  const note = button.parentElement;
  const parent = note?.parentElement;
  const page = button.closest<HTMLElement>("[data-slot=app-page-main]");
  const index = note && parent ? [...parent.children].indexOf(note) : -1;
  flushSync(dismiss);
  const next = parent?.children[index]?.querySelector<HTMLElement>(
    ":scope > [data-slot=note-button-close]",
  );
  (next ?? page)?.focus({ preventScroll: true });
}

/** Whether a note's `until` has passed. A note without one never expires. */
function isExpired(until: unknown) {
  return until instanceof Date && until.getTime() <= Date.now();
}

export function NoteDismissible({
  cookieKey,
  until,
  children,
  ...props
}: React.ComponentProps<typeof Note> & {
  // the layout seeds dismissed state only for cookies matching this prefix
  cookieKey: `note_${string}`;
  /** The note stops showing from this moment on, dismissed or not. */
  until?: Date;
}) {
  const notes = useContext(DismissedNotesContext);
  // no config: the hook's number `expires` builds an invalid cookie (session-only); the bare setter uses a valid 1y expiry
  const [cookie, setCookie] = useCookieState<"true" | "false">(cookieKey);

  const hidden = notes
    ? notes.dismissed.includes(cookieKey)
    : cookie === "false";
  if (hidden || isExpired(until)) return null;

  return (
    <Note {...props}>
      {children}
      <NoteButtonClose
        onClick={(event) =>
          dismissKeepingFocus(event.currentTarget, () => {
            setCookie("false");
            notes?.dismiss(cookieKey);
          })
        }
      />
    </Note>
  );
}

/**
 * Shows one banner at a time: the first child `NoteDismissible` neither
 * dismissed nor past its `until`. Order the children by priority; dismissing one shows the next.
 * Needs a `DismissedNotesProvider` above it to know what was dismissed.
 */
export function NoteDismissibleGroup({
  children,
}: {
  children: React.ReactNode;
}) {
  const dismissed = useContext(DismissedNotesContext)?.dismissed ?? [];
  const first = Children.toArray(children).find(
    (child) =>
      isValidElement<{ cookieKey?: unknown; until?: unknown }>(child) &&
      typeof child.props.cookieKey === "string" &&
      !dismissed.includes(child.props.cookieKey) &&
      !isExpired(child.props.until),
  );
  return first ?? null;
}
