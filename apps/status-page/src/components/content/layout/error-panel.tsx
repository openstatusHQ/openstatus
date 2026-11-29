import { Button } from "@openstatus/ui/components/ui/button";
import { cn } from "@openstatus/ui/lib/utils";

export function ErrorPanel({
  children,
  className,
  ...props
}: React.ComponentProps<"main">) {
  return (
    <main
      data-slot="error-panel"
      className={cn(
        "bg-background flex min-h-screen w-full flex-col space-y-6 p-4 md:p-8",
        className,
      )}
      {...props}
    >
      <div className="flex flex-1 flex-col items-center justify-center gap-8">
        <div className="bg-card mx-auto max-w-xl border text-center">
          <div className="flex flex-col gap-4 p-6 sm:p-12">{children}</div>
        </div>
      </div>
    </main>
  );
}

export function ErrorPanelDescription({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="error-panel-description"
      className={cn("text-muted-foreground text-sm sm:text-base", className)}
      {...props}
    />
  );
}

export function ErrorPanelButton({
  className,
  size = "lg",
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      size={size}
      className={cn("cursor-pointer", className)}
      {...props}
    />
  );
}
