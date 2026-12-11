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

export function NoteDismissible({
  cookieKey,
  children,
  ...props
}: React.ComponentProps<typeof Note> & {
  // the layout seeds dismissed state only for cookies matching this prefix
  cookieKey: `note_${string}`;
}) {
  const notes = useContext(DismissedNotesContext);
  // no config: the hook's number `expires` builds an invalid cookie (session-only); the bare setter uses a valid 1y expiry
  const [cookie, setCookie] = useCookieState<"true" | "false">(cookieKey);

  const hidden = notes
    ? notes.dismissed.includes(cookieKey)
    : cookie === "false";
  if (hidden) return null;

  return (
    <Note {...props}>
      {children}
      <NoteButtonClose
        onClick={() => {
          setCookie("false");
          notes?.dismiss(cookieKey);
        }}
      />
    </Note>
  );
}

/**
 * Shows one banner at a time: the first child `NoteDismissible` not yet
 * dismissed. Order the children by priority; dismissing one shows the next.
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
      isValidElement<{ cookieKey?: unknown }>(child) &&
      typeof child.props.cookieKey === "string" &&
      !dismissed.includes(child.props.cookieKey),
  );
  return first ?? null;
}
