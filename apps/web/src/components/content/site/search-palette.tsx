import {
  Loading,
  Search as SearchIcon,
  Close as XIcon,
} from "@openstatus/icons";
import { Command, CommandList } from "@openstatus/ui/components/ui/command";
import {
  DialogContent,
  DialogTitle,
} from "@openstatus/ui/components/ui/dialog";
import { Command as CommandPrimitive } from "cmdk";

import { cn } from "../../../lib/utils";

const PLACEMENT = {
  /** A header tile that only exists on the wide layout. */
  desktop: "hidden lg:flex",
  /** A header tile that takes the middle three columns on the wide layout. */
  wide: "lg:col-span-3",
} as const;

export function SearchTrigger({
  className,
  active,
  placement,
  ...props
}: React.ComponentProps<"button"> & {
  active?: boolean;
  placement?: keyof typeof PLACEMENT;
}) {
  return (
    <button
      type="button"
      data-slot="search-trigger"
      className={cn(
        "hover:bg-muted flex w-full items-center text-left",
        active && "bg-muted!",
        placement && PLACEMENT[placement],
        className,
      )}
      {...props}
    />
  );
}

export function SearchDialogContent({
  className,
  title,
  children,
  ...props
}: React.ComponentProps<typeof DialogContent> & { title: string }) {
  return (
    <DialogContent
      className={cn(
        "top-[15%] translate-y-0 overflow-hidden rounded-none p-0 font-mono shadow-2xl lg:max-w-2xl xl:max-w-3xl",
        className,
      )}
      {...props}
    >
      <DialogTitle className="sr-only">{title}</DialogTitle>
      {children}
    </DialogContent>
  );
}

export function SearchCommand({
  className,
  ...props
}: React.ComponentProps<typeof Command>) {
  return <Command className={cn("rounded-none", className)} {...props} />;
}

export function SearchInputRow({
  className,
  loading,
  children,
  ...props
}: React.ComponentProps<"div"> & { loading?: boolean }) {
  return (
    <div
      data-slot="search-input-row"
      className={cn("flex items-center gap-2 border-b px-3", className)}
      cmdk-input-wrapper=""
      {...props}
    >
      {loading ? (
        <Loading className="h-4 w-4 shrink-0 animate-spin opacity-50" />
      ) : (
        <SearchIcon className="h-4 w-4 shrink-0 opacity-50" />
      )}
      {children}
    </div>
  );
}

/** The corpus the palette is searching. `onClear` adds the unpin button. */
export function SearchScope({
  className,
  onClear,
  children,
  ...props
}: React.ComponentProps<"span"> & { onClear?: () => void }) {
  return (
    <span
      data-slot="search-scope"
      className={cn(
        "bg-muted text-muted-foreground inline-flex shrink-0 items-center border px-1.5 py-0.5 text-xs",
        onClear && "gap-1",
        className,
      )}
      {...props}
    >
      {children}
      {onClear ? (
        <button
          type="button"
          aria-label="Clear scope"
          className="opacity-60 hover:opacity-100"
          onClick={onClear}
        >
          <XIcon className="h-3 w-3" />
        </button>
      ) : null}
    </span>
  );
}

export function SearchInput({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <CommandPrimitive.Input
      className={cn(
        "placeholder:text-foreground-muted flex h-11 w-full rounded-none bg-transparent py-3 text-sm outline-hidden disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function SearchList({
  className,
  ...props
}: React.ComponentProps<typeof CommandList>) {
  return (
    <CommandList
      className={cn(
        "max-h-[50vh] lg:max-h-[60vh] [&_[cmdk-item]]:rounded-none",
        className,
      )}
      {...props}
    />
  );
}

export function SearchHit({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="search-hit"
      className={cn("grid min-w-0", className)}
      {...props}
    />
  );
}

/** One line of a hit. `html` is the text with `<mark>` around the matches. */
export function SearchHitLine({
  className,
  html,
  tone,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  html: string;
  tone?: "muted";
}) {
  return (
    <span
      data-slot="search-hit-line"
      className={cn(
        "block truncate",
        tone === "muted" && "text-muted-foreground text-xs",
        className,
      )}
      // oxlint-disable-next-line react/no-danger -- the search index is built from our own content
      dangerouslySetInnerHTML={{ __html: html }}
      {...props}
    />
  );
}
