import { Badge } from "@openstatus/ui/components/ui/badge";
import {
  FormControl,
  FormItem,
  FormLabel,
} from "@openstatus/ui/components/ui/form";
import {
  RadioGroup,
  RadioGroupItem,
} from "@openstatus/ui/components/ui/radio-group";
import { cn } from "@openstatus/ui/lib/utils";

/** A single-choice field shown as a wrapping row of badges. */
export function ChoiceChips({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroup>) {
  return (
    <RadioGroup className={cn("flex flex-wrap gap-2", className)} {...props} />
  );
}

/** `value` doubles as the element id that ties the hidden radio to its badge. */
export function ChoiceChip({
  value,
  selected,
  icon: Glyph,
  children,
}: {
  value: string;
  selected: boolean;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <FormItem className="space-y-0">
      <FormControl>
        <RadioGroupItem value={value} id={value} className="sr-only" />
      </FormControl>
      <FormLabel htmlFor={value} className="cursor-pointer font-normal">
        <Badge
          variant={selected ? "default" : "outline"}
          className={cn(
            "transition-colors",
            !selected &&
              "text-muted-foreground hover:border-foreground hover:text-foreground",
          )}
        >
          <Glyph className="size-3" />
          {children}
        </Badge>
      </FormLabel>
    </FormItem>
  );
}
