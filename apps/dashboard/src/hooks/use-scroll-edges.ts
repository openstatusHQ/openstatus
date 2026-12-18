import * as React from "react";

/** Sets the attributes the `[data-scroll-fade]` mask in globals.css reads. */
export function useScrollEdges(ref: React.RefObject<HTMLElement | null>) {
  const [edges, setEdges] = React.useState({ start: false, end: false });
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      // 1px slack: fractional widths never quite reach the end
      const next = { start: el.scrollLeft > 1, end: el.scrollLeft < max - 1 };
      setEdges((current) =>
        current.start === next.start && current.end === next.end
          ? current
          : next,
      );
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [ref]);
  return {
    "data-fade-start": edges.start || undefined,
    "data-fade-end": edges.end || undefined,
  };
}
