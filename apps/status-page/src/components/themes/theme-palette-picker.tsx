"use client";

import { Theme } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { useSidebar } from "@openstatus/ui/components/ui/sidebar";
import { Tooltip, TooltipTrigger } from "@openstatus/ui/components/ui/tooltip";

import { TooltipContentShortcut } from "@/components/common/tooltip-shortcut";

export function ThemePalettePicker() {
  const { toggleSidebar } = useSidebar();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon" variant="outline" onClick={toggleSidebar}>
          <Theme />
        </Button>
      </TooltipTrigger>
      <TooltipContentShortcut keys={["⌘", "B"]}>
        Toggle Sidebar
      </TooltipContentShortcut>
    </Tooltip>
  );
}
