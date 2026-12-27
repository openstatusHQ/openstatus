import { Button } from "@openstatus/ui/components/ui/button";
import { cn } from "@openstatus/ui/lib/utils";

const PANEL = {
  // inside the app shell's card, under an `AppHeader`: fills the rest of it
  // (and scrolls in it from md up), sidebar-toned, narrow
  app: {
    main: "min-h-app-below-header flex w-full flex-1 flex-col items-center p-4 md:min-h-0 md:overflow-y-auto md:p-8",
    // auto margins centre it, and unlike `justify-center` keep a tall card scrollable
    card: "border-border bg-sidebar m-auto w-full max-w-md rounded-lg border",
    body: "flex flex-col gap-6 p-6 sm:p-8",
  },
  // outside any layout: the whole document is the error
  root: {
    main: "bg-background flex min-h-screen w-full flex-col space-y-6 p-4 md:p-8",
    card: "bg-card mx-auto max-w-xl rounded-lg border text-center",
    body: "flex flex-col gap-4 p-6 sm:p-12",
  },
} as const;

export function ErrorPanel({
  children,
  className,
  variant = "app",
  ...props
}: React.ComponentProps<"div"> & { variant?: keyof typeof PANEL }) {
  const classes = PANEL[variant];
  // the shell's card is already the page's `main`; alone, the panel is it
  const Root = variant === "root" ? "main" : "div";
  const card = (
    <div className={classes.card}>
      <div className={classes.body}>{children}</div>
    </div>
  );
  return (
    <Root
      data-slot="error-panel"
      className={cn(classes.main, className)}
      {...props}
    >
      {variant === "root" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-8">
          {card}
        </div>
      ) : (
        card
      )}
    </Root>
  );
}

export function ErrorPanelHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="error-panel-header"
      className={cn("flex flex-col gap-1 text-center", className)}
      {...props}
    />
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

export function ErrorPanelLink({
  className,
  ...props
}: React.ComponentProps<"a">) {
  return (
    <a
      data-slot="error-panel-link"
      className={cn("text-foreground underline underline-offset-4", className)}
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
