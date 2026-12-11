import type { IconType } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import * as React from "react";

import {
  SidebarPanelEmpty,
  SidebarPanelLabelCell,
  SidebarPanelList,
  SidebarPanelListAction,
  SidebarPanelListButton,
  SidebarPanelListItem,
  SidebarPanelRow,
  SidebarPanelSection,
  SidebarPanelTable,
  SidebarPanelValueCell,
  SidebarPanelValueText,
} from "@/components/content/nav/sidebar-panel";
import { QuickActions } from "@/components/dropdowns/quick-actions";

export type SidebarMetadataItem = {
  label: string;
  value: React.ReactNode;
  isNested?: boolean;
};

export type SidebarMetadataListItem = {
  /** Stable React key + handle for `active` matching. */
  id: string | number;
  label: React.ReactNode;
  /** Trailing meta on the row (e.g. "2m ago"). */
  meta?: React.ReactNode;
  /** Optional small leading icon. */
  icon?: IconType;
  /** Click target — renders as `next/link` when set. */
  href?: string;
  /** Marks this row as the current selection. */
  active?: boolean;
  /** Hover-revealed `…` button that opens a `QuickActions` dropdown. */
  actions?: {
    id: string;
    label: string;
    icon: IconType;
    variant: "default" | "destructive";
    onClick?: () => Promise<void> | void;
  }[];
  /** Destructive item in the same `…` dropdown, with confirmation dialog. */
  deleteAction?: {
    confirmationValue?: string;
    submitAction: () => Promise<void>;
  };
};

/**
 * Metadata section in `SidebarRight`. Two shapes:
 *  - `type: "table"` (default) — label/value rows with copy-on-tap.
 *  - `type: "list"` — clickable rows with optional active state, leading
 *    icon, trailing meta and a hover-revealed action.
 */
export type SidebarMetadataProps =
  | {
      label: string;
      type?: "table";
      items?: SidebarMetadataItem[];
      /** Shown when `items` is empty. Defaults to "None". */
      emptyMessage?: string;
    }
  | {
      label: string;
      type: "list";
      items?: SidebarMetadataListItem[];
      /** Shown when `items` is empty. Defaults to "None". */
      emptyMessage?: string;
    };

export function SidebarMetadata(props: SidebarMetadataProps) {
  const { label, emptyMessage = "None" } = props;
  return (
    <SidebarPanelSection label={label}>
      {props.type === "list" ? (
        <SidebarMetadataList
          items={props.items ?? []}
          emptyMessage={emptyMessage}
        />
      ) : (
        <SidebarMetadataTable
          items={props.items ?? []}
          emptyMessage={emptyMessage}
        />
      )}
    </SidebarPanelSection>
  );
}

function SidebarMetadataTable({
  items,
  emptyMessage,
}: {
  items: {
    label: string;
    value: React.ReactNode;
    isNested?: boolean;
    tooltip?: string;
  }[];
  emptyMessage: string;
}) {
  if (items.length === 0) {
    return <SidebarPanelEmpty>{emptyMessage}</SidebarPanelEmpty>;
  }
  return (
    <SidebarPanelTable>
      {items.map((item, index) => (
        <SidebarPanelRow key={`${item.label}-${index}`}>
          <SidebarPanelLabelCell nested={item.isNested}>
            {item.label}
          </SidebarPanelLabelCell>
          <SidebarMetadataTableCell>{item.value}</SidebarMetadataTableCell>
        </SidebarPanelRow>
      ))}
    </SidebarPanelTable>
  );
}

function SidebarMetadataList({
  items,
  emptyMessage,
}: {
  items: SidebarMetadataListItem[];
  emptyMessage: string;
}) {
  if (items.length === 0) {
    return <SidebarPanelEmpty>{emptyMessage}</SidebarPanelEmpty>;
  }
  return (
    <SidebarPanelList>
      {items.map((item) => {
        const hasMenu = (item.actions?.length ?? 0) > 0 || !!item.deleteAction;
        return (
          <SidebarPanelListItem key={item.id}>
            <SidebarPanelListButton href={item.href} active={item.active}>
              {item.icon ? <Icon icon={item.icon} size="3.5" /> : null}
              <Text grow truncate>
                {item.label}
              </Text>
              {item.meta != null ? (
                <Text tone="muted" font="mono" size="xs" push shrink={false}>
                  {item.meta}
                </Text>
              ) : null}
            </SidebarPanelListButton>
            {hasMenu ? (
              <QuickActions
                actions={item.actions}
                deleteAction={item.deleteAction}
                side="right"
                align="start"
              >
                <SidebarPanelListAction />
              </QuickActions>
            ) : null}
          </SidebarPanelListItem>
        );
      })}
    </SidebarPanelList>
  );
}

function SidebarMetadataTableCell({ children }: { children: React.ReactNode }) {
  const ref = React.useRef<HTMLTableCellElement>(null);
  const [isTruncated, setIsTruncated] = React.useState(false);
  const { copy, isCopied } = useCopyToClipboard();
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (ref.current) {
      setIsTruncated(ref.current.scrollWidth > ref.current.clientWidth);
    }
  }, [ref]);

  const handleClick = () => {
    if (typeof children === "string") {
      copy(children, { withToast: false, timeout: 1000 });
    }
  };

  React.useEffect(() => {
    if (isCopied) setOpen(true);
  }, [isCopied]);

  return (
    <SidebarPanelValueCell
      ref={ref}
      copyable={typeof children === "string"}
      onClick={handleClick}
    >
      <TooltipProvider>
        {isTruncated || isCopied ? (
          <Tooltip open={open} onOpenChange={setOpen}>
            <TooltipTrigger
              // NOTE: all the prevent default events avoid the tooltip to hide and show again
              onClick={(event) => event.preventDefault()}
              onPointerDown={(event) => event.preventDefault()}
              asChild
            >
              <SidebarPanelValueText>{children}</SidebarPanelValueText>
            </TooltipTrigger>
            <TooltipContent
              onPointerDownOutside={(event) => event.preventDefault()}
              side="left"
            >
              {isCopied ? "Copied" : children}
            </TooltipContent>
          </Tooltip>
        ) : (
          children
        )}
      </TooltipProvider>
    </SidebarPanelValueCell>
  );
}
