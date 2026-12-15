import { Check, Copy } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@openstatus/ui/components/ui/dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@openstatus/ui/components/ui/tabs";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import type { DialogProps } from "@radix-ui/react-dialog";

import { InlineCode } from "@/components/common/inline/code";
import { Link } from "@/components/common/link/link";
import { DialogContentScroll } from "@/components/common/overlay/dialog-content";
import {
  DialogCodeBlock,
  DialogCodeBlockAction,
} from "@/components/content/dialog-shell";

// TODL: make it dynamic
const YML = `openstatus-marketing:
  name: OpenStatus Marketing
  description: Marketing website for OpenStatus
  active: true
  public: false
  frequency: "10m"
  regions: ["ams", "fra", "gru", "sin", "iad"]
  kind: "http"
  request:
    url: https://api.openstatus.dev
    method: GET`;

export function ExportCodeDialog(props: DialogProps) {
  const { copy, isCopied } = useCopyToClipboard();

  return (
    <Dialog {...props}>
      <DialogContentScroll>
        <DialogHeader>
          <DialogTitle>Export Configuration</DialogTitle>
          <DialogDescription>
            Export and manage your monitor configuration using Infra as Code.
          </DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="yml">
          <TabsList>
            <TabsTrigger value="yml">YAML</TabsTrigger>
            <TabsTrigger value="terraform">Terraform</TabsTrigger>
          </TabsList>
          <TabsContent value="yml">
            <Stack gap="2">
              <DialogCodeBlock>
                {YML}
                <DialogCodeBlockAction
                  icon={isCopied ? Check : Copy}
                  onClick={() => copy(YML, { withToast: false, timeout: 1000 })}
                />
              </DialogCodeBlock>
              <Text as="p" tone="muted" size="xs">
                Use a <InlineCode>monitor.openstatus.yml</InlineCode> file to
                configure your monitors. <Link href="#">Read more.</Link>
              </Text>
            </Stack>
          </TabsContent>
          <TabsContent value="terraform">
            <Stack gap="2">
              <DialogCodeBlock>TODO:</DialogCodeBlock>
              {/* TODO: only showcase if there are any assertions */}
              <Text as="p" tone="destructive" size="xs">
                The Terraform provider does not support assertions yet.
              </Text>
              <Text as="p" tone="muted" size="xs">
                Use a Terraform provider to manage your monitors.{" "}
                <Link href="#">Read more.</Link>
              </Text>
            </Stack>
          </TabsContent>
        </Tabs>
      </DialogContentScroll>
    </Dialog>
  );
}
