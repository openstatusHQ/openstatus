import { Progress } from "@openstatus/ui/components/ui/progress";

interface BillingProgressProps {
  label: string;
  value: number;
  max: number;
}

export function BillingProgress({ label, value, max }: BillingProgressProps) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <div className="text-muted-foreground flex justify-between text-sm">
          <div className="font-medium">{label}</div>
          <div className="font-mono">
            <span className="text-foreground">
              {new Intl.NumberFormat("de-DE").format(value)}
            </span>
            /{new Intl.NumberFormat("de-DE").format(max)}
          </div>
        </div>
        {/* Over the limit after a downgrade: above 100 the bar renders empty. */}
        <Progress value={Math.min((value / max) * 100, 100)} />
      </div>
    </div>
  );
}
