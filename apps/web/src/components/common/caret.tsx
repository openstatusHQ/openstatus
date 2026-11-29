import { cn } from "../../lib/utils";

/** The ▲ of a menu trigger. Flips while the nearest `group` ancestor is open. */
export function Caret({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="caret"
      aria-hidden="true"
      className={cn(
        "text-muted-foreground group-hover:text-foreground group-data-[state=open]:text-foreground relative top-[1px] shrink-0 origin-center font-sans text-[10px] transition duration-300 group-data-[state=open]:rotate-180",
        className,
      )}
      {...props}
    >
      ▲
    </span>
  );
}
