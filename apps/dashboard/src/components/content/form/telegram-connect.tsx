import { Input } from "@openstatus/ui/components/ui/input";
import { QRCode } from "@openstatus/ui/components/ui/qr-code";
import { Skeleton } from "@openstatus/ui/components/ui/skeleton";
import { TabsList, TabsTrigger } from "@openstatus/ui/components/ui/tabs";
import { cn } from "@openstatus/ui/lib/utils";

/** A tab list spanning its container, with equal-width triggers. */
export function TabsListFull({
  className,
  ...props
}: React.ComponentProps<typeof TabsList>) {
  return <TabsList className={cn("w-full", className)} {...props} />;
}

export function TabsTriggerFill({
  className,
  ...props
}: React.ComponentProps<typeof TabsTrigger>) {
  return <TabsTrigger className={cn("flex-1", className)} {...props} />;
}

/** A value the flow filled in, shown in an input the user cannot edit. */
export function ReadOnlyInput({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "readOnly">) {
  return <Input readOnly className={cn("bg-muted", className)} {...props} />;
}

export function ConnectQRCode({
  className,
  ...props
}: React.ComponentProps<typeof QRCode>) {
  return (
    <QRCode
      className={cn("overflow-hidden rounded-md", className)}
      {...props}
    />
  );
}

/** Holds the 200px box of a `ConnectQRCode` while its token loads. */
export function ConnectQRCodeSkeleton({
  className,
  ...props
}: React.ComponentProps<typeof Skeleton>) {
  return <Skeleton className={cn("size-[200px]", className)} {...props} />;
}
