import { useEffect } from "react";

import { isPageShortcut } from "@/lib/keyboard";

/** On screen, enabled, and not behind an open dialog. */
function isReachable(element: HTMLElement) {
  return (
    !element.matches(":disabled") &&
    !element.closest('[inert], [aria-hidden="true"]') &&
    element.checkVisibility()
  );
}

/**
 * A bare letter clicks the element these props are spread on. With several on
 * the page, the first one in reach takes it.
 */
export function usePageShortcut(key: string) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isPageShortcut(e, key)) return;
      const target = [
        ...document.querySelectorAll<HTMLElement>(`[data-shortcut="${key}"]`),
      ].find(isReachable);
      if (!target) return;
      // also stops the other mounted shortcuts for this key
      e.preventDefault();
      target.click();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [key]);

  return {
    "data-shortcut": key,
    "aria-keyshortcuts": key.toUpperCase(),
  };
}
