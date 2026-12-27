import { useHydrated } from "@/hooks/use-hydrated";

/**
 * A focused field or an open overlay (select, menu, dialog) owns the keyboard; page shortcuts skip it.
 * A closed select or popover trigger does not: it keeps the focus after a pick, and while it is open the
 * focus sits in its listbox or dialog.
 */
export function isKeyboardOwned(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.matches("input, textarea, select") ||
      !!target.closest(
        '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
      ))
  );
}

/** ⌘/Ctrl+Esc clears the page filters, unless a field or overlay owns the keyboard. */
export function isResetShortcut(
  e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "repeat" | "target">,
) {
  return (
    e.key === "Escape" &&
    (e.metaKey || e.ctrlKey) &&
    !e.repeat &&
    !isKeyboardOwned(e.target)
  );
}

/** A bare letter meant for the page: nothing is typed, held or already handled. */
export function isPageShortcut(
  e: Pick<
    KeyboardEvent,
    | "key"
    | "metaKey"
    | "ctrlKey"
    | "altKey"
    | "shiftKey"
    | "repeat"
    | "isComposing"
    | "defaultPrevented"
    | "target"
  >,
  key: string,
) {
  return (
    // absent on the keydown a browser sends when it autofills a field
    e.key?.toLowerCase() === key &&
    !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) &&
    !(e.repeat || e.isComposing || e.defaultPrevented) &&
    !isKeyboardOwned(e.target)
  );
}

/** "⌘" on Apple platforms, "Ctrl" elsewhere; ⌘ until hydrated. */
export function useModifierKey() {
  const hydrated = useHydrated();
  return hydrated ? getModifierKey(navigator.userAgent) : "⌘";
}

export function getModifierKey(userAgent: string) {
  return /Mac|iPhone|iPad|iPod/.test(userAgent) ? "⌘" : "Ctrl";
}
