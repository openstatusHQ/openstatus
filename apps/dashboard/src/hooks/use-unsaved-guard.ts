import { useEffect } from "react";

// the prompts of the dirty editors on the page, usually none or one
const pending = new Set<string>();

/**
 * For navigation that is not a link (`router.push` from a menu): false when
 * there is unsaved work and the user chose to stay.
 */
export function confirmLeave() {
  for (const message of pending) {
    if (!window.confirm(message)) return false;
  }
  return true;
}

/**
 * Asks before unsaved work is left behind: the browser's own prompt on a
 * reload or a closed tab, and a confirm on a link to another page.
 */
export function useUnsavedGuard(
  dirty: boolean,
  message = "You have unsaved changes. Leave without saving?",
) {
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      // a new tab or window keeps this one open
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const link =
        event.target instanceof Element ? event.target.closest("a") : null;
      if (!link?.href || link.target === "_blank" || link.download) return;
      const url = new URL(link.href, window.location.href);
      if (
        url.origin === window.location.origin &&
        url.pathname === window.location.pathname
      ) {
        return;
      }
      // capture, so the router never sees a click that was called off
      if (!window.confirm(message)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    pending.add(message);
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      pending.delete(message);
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, message]);
}
