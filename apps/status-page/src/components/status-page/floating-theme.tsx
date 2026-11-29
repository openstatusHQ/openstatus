"use client";

import { Close, Theme } from "@openstatus/icons";
import { THEME_KEYS } from "@openstatus/theme-store";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import { Popover } from "@openstatus/ui/components/ui/popover";
import { useEffect } from "react";
import { useState } from "react";

import { IconButton } from "@/components/common/button/icon-button";
import { ThemeSelect } from "@/components/common/theme-select";
import {
  FloatingPopover,
  FloatingPopoverBody,
  FloatingPopoverCard,
  FloatingPopoverCardContent,
  FloatingPopoverContent,
  FloatingPopoverDescription,
  FloatingPopoverField,
  FloatingPopoverHeader,
  FloatingPopoverTitle,
  FloatingPopoverTrigger,
} from "@/components/content/theme/floating-popover";
import { ThemeCommunityCombobox } from "@/components/themes/theme-community-combobox";

import { clearThemeDraft, readThemeDraft } from "../../lib/theme-draft";
import { useStatusPage } from "./floating-button";

export const COMMUNITY_THEME = THEME_KEYS;
export type CommunityTheme = (typeof COMMUNITY_THEME)[number];

export function FloatingTheme() {
  const { communityTheme, setCommunityTheme, draftTheme, setDraftTheme } =
    useStatusPage();
  const [display, setDisplay] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const enabled = sessionStorage.getItem("community-theme") === "true";
    const host = window.location.host;
    if (
      (host.includes("localhost") ||
        host.includes("stpg.dev") ||
        host.includes("openstatus.dev") ||
        host.includes("vercel.app")) &&
      enabled
    ) {
      setDisplay(true);
      setOpen(true);
      setDraftTheme(readThemeDraft());
    }
  }, [setDraftTheme]);

  function discardDraft() {
    clearThemeDraft();
    setDraftTheme(null);
  }

  if (!display) return null;

  return (
    <FloatingPopover>
      <Popover open={open} onOpenChange={setOpen}>
        <FloatingPopoverTrigger label="Open theme settings">
          <Icon icon={Theme} size="5" />
        </FloatingPopoverTrigger>
        <FloatingPopoverContent>
          <FloatingPopoverBody>
            <FloatingPopoverHeader>
              <FloatingPopoverTitle>Theme Settings</FloatingPopoverTitle>
              <FloatingPopoverDescription>
                Test community themes on the status page.
              </FloatingPopoverDescription>
            </FloatingPopoverHeader>
            <FloatingPopoverField label="Theme Mode" htmlFor="theme">
              <ThemeSelect id="theme" />
            </FloatingPopoverField>
            {draftTheme ? (
              <FloatingPopoverField
                label="Draft"
                description="Previewing the theme from the builder. Discard it to switch between community themes."
              >
                <FloatingPopoverCard>
                  <FloatingPopoverCardContent>
                    <Text as="div" size="sm" truncate>
                      {draftTheme.name}
                    </Text>
                    <Text as="div" tone="muted" font="mono" size="xs" truncate>
                      {draftTheme.id}
                    </Text>
                  </FloatingPopoverCardContent>
                  <IconButton label="Discard draft" onClick={discardDraft}>
                    <Close />
                  </IconButton>
                </FloatingPopoverCard>
              </FloatingPopoverField>
            ) : (
              <FloatingPopoverField
                label="Community Theme"
                htmlFor="community-theme"
              >
                <ThemeCommunityCombobox
                  id="community-theme"
                  value={communityTheme}
                  onValueChange={setCommunityTheme}
                />
              </FloatingPopoverField>
            )}
          </FloatingPopoverBody>
        </FloatingPopoverContent>
      </Popover>
    </FloatingPopover>
  );
}
