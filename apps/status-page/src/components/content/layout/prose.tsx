import { cn } from "@openstatus/ui/lib/utils";

export function Prose({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="prose"
      className={cn("prose dark:prose-invert prose-sm max-w-none", className)}
      {...props}
    />
  );
}

export function ProseList({ className, ...props }: React.ComponentProps<"ul">) {
  return <ul data-slot="prose-list" className={className} {...props} />;
}

export function ProseCode({
  className,
  ...props
}: React.ComponentProps<"code">) {
  return <code data-slot="prose-code" className={className} {...props} />;
}
