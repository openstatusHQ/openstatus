// A pair is a muted label and a mono value on one 28px line: a property under
// a detail title, a filter above a table.
export const pairClassName =
  "inline-flex h-7 max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap pointer-coarse:h-11";

// A pair you can act on: it fills on hover and while what it opens is open.
export const pairActionClassName =
  "group/pair focus-visible:ring-ring/50 data-[state=open]:bg-accent cursor-pointer touch-manipulation rounded-md px-1.5 outline-none transition-[background-color,box-shadow] hover:bg-(--pair-hover) focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-50";
