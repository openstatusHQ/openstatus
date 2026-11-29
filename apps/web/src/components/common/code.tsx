import { cn } from "../../lib/utils";

export function Code({
  className,
  block,
  ...props
}: React.ComponentProps<"code"> & {
  /** One line of a `CodeBlock`. */
  block?: boolean;
}) {
  return (
    <code
      data-slot="code"
      className={cn(block && "block break-words", className)}
      {...props}
    />
  );
}

export function CodeBlock({
  className,
  ...props
}: React.ComponentProps<"pre">) {
  return (
    <pre
      data-slot="code-block"
      className={cn("my-0! break-words whitespace-pre-wrap", className)}
      {...props}
    />
  );
}
