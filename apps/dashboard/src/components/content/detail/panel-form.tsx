import { Close } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { Label } from "@openstatus/ui/components/ui/label";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";

type Glyph = React.ComponentType<{ className?: string }>;

/**
 * A form in the right panel, in place of the page's properties: what is
 * selected on the page, edited where its properties would be.
 */
export function PanelForm(props: { children: React.ReactNode }) {
  return <Stack data-slot="panel-form" direction="column" gap="4" {...props} />;
}

/** An icon-only control in a panel form: its label is also its tooltip. */
export function PanelIconButton({
  label,
  icon,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "children" | "aria-label"> & {
  label: string;
  icon: Glyph;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} {...props}>
          <Icon icon={icon} tone="muted" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** What the form edits, its actions, and the way back to the properties. */
export function PanelFormHeader({
  title,
  closeLabel = "Close",
  onClose,
  children,
}: {
  title: string;
  closeLabel?: string;
  onClose: () => void;
  /** Actions on what is edited, before the close button. */
  children?: React.ReactNode;
}) {
  return (
    <Stack data-slot="panel-form-header" direction="row" gap="1" align="center">
      <Text size="sm" weight="medium" truncate grow>
        {title}
      </Text>
      {children}
      <PanelIconButton label={closeLabel} icon={Close} onClick={onClose} />
    </Stack>
  );
}

/** A line under a control or a list: what it does, or what is wrong with it. */
export function PanelHint({
  tone = "muted",
  children,
}: {
  tone?: "muted" | "destructive" | "warning";
  children: React.ReactNode;
}) {
  return (
    <Text data-slot="panel-hint" tone={tone} size="xs">
      {children}
    </Text>
  );
}

/** A label, its control and an optional hint, one under the other. */
export function PanelField({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Stack data-slot="panel-field" direction="column" gap="1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <PanelHint>{hint}</PanelHint> : null}
    </Stack>
  );
}

/** What is wrong with what the form edits, errors and warnings alike. */
export function PanelIssues({
  issues,
}: {
  issues: { key: string; severity: "error" | "warning"; text: string }[];
}) {
  if (issues.length === 0) return null;
  return (
    <Stack data-slot="panel-issues" as="ul" direction="column" gap="1">
      {issues.map((issue) => (
        <Text
          as="li"
          key={issue.key}
          size="xs"
          tone={issue.severity === "error" ? "destructive" : "warning"}
        >
          {issue.text}
        </Text>
      ))}
    </Stack>
  );
}

/** A row of the form's own small actions: "Add condition", "Remove hours". */
export function PanelActions(props: { children: React.ReactNode }) {
  return <Stack data-slot="panel-actions" direction="row" gap="2" {...props} />;
}
