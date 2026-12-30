import { usePathname } from "next/navigation";
import * as React from "react";

// Next and the browser restore only the document's scroll; from md up the
// page scrolls inside `AppPageMain`, so this does it there.

// The Navigation API is not in TypeScript's DOM lib yet; this is the part
// used here. Without it, entries are keyed by URL.
type NavigationLike = EventTarget & {
  currentEntry: { key: string } | null;
};
type EntryChangeEvent = Event & { navigationType?: string | null };

function getNavigation() {
  // safe because callers handle undefined and read only currentEntry.key and events
  return (window as unknown as { navigation?: NavigationLike }).navigation;
}

function entryKey() {
  return getNavigation()?.currentEntry?.key ?? window.location.href;
}

const positions = new Map<string, number>();
let lastTraverse: string | null = null;

// one listener for the whole app, installed with the first scroller
let installed = false;
function install() {
  if (installed) return;
  installed = true;
  const navigation = getNavigation();
  if (navigation) {
    navigation.addEventListener("currententrychange", (event) => {
      const type = (event as EntryChangeEvent).navigationType;
      // Next replaces the entry's state after every navigation; a replace
      // keeps the entry's key, so it must not end a pending restore
      if (type === "replace") return;
      lastTraverse = type === "traverse" ? entryKey() : null;
    });
  } else {
    window.addEventListener("popstate", () => {
      lastTraverse = entryKey();
    });
    window.addEventListener("click", () => {
      lastTraverse = null;
    });
  }
}

/** Puts `el` at `top` once the content is tall enough, for up to 3s. */
function restore(el: HTMLElement, top: number) {
  const deadline = performance.now() + 3000;
  const resize = new ResizeObserver(() => attempt());
  const mutation = new MutationObserver(() => {
    for (const child of el.children) resize.observe(child);
    attempt();
  });
  const stop = () => {
    resize.disconnect();
    mutation.disconnect();
    for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) {
      el.removeEventListener(type, stop);
    }
  };
  function attempt() {
    el.scrollTop = top;
    if (Math.abs(el.scrollTop - top) < 2 || performance.now() > deadline) {
      stop();
    }
  }
  // the reader taking over wins over a late restore
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) {
    el.addEventListener(type, stop, { passive: true, once: true });
  }
  for (const child of el.children) resize.observe(child);
  mutation.observe(el, { childList: true, subtree: true });
  attempt();
  return stop;
}

function isScroller(el: HTMLElement) {
  return getComputedStyle(el).overflowY !== "visible";
}

/** Space and PageDown scroll the card without a click first. */
function focusIfIdle(el: HTMLElement) {
  const active = document.activeElement;
  if (!active || active === document.body) el.focus({ preventScroll: true });
}

export function useAppPageScroller() {
  const ref = React.useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const previous = React.useRef<string | null>(null);

  React.useEffect(() => {
    install();
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        positions.set(entryKey(), el.scrollTop);
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", onScroll);
    };
  }, []);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const first = previous.current === null;
    const changed = previous.current !== pathname;
    previous.current = pathname;
    if (!changed) return;
    focusIfIdle(el);
    if (!isScroller(el)) return;
    const key = entryKey();
    if (lastTraverse === key) {
      lastTraverse = null;
      return restore(el, positions.get(key) ?? 0);
    }
    // a fresh mount already starts at the top; a kept one must be reset
    if (!first && !window.location.hash) el.scrollTop = 0;
  }, [pathname]);

  return ref;
}

/** Scrolls the page to its end: the card's scroller from md up, else the document. */
export function scrollAppPageToEnd() {
  const main = document.querySelector<HTMLElement>(
    '[data-slot="app-page-main"]',
  );
  if (main && isScroller(main)) main.scrollTop = main.scrollHeight;
  else window.scrollTo({ top: document.body.scrollHeight });
}
