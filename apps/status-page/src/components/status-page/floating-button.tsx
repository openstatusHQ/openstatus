"use client";

import { Settings } from "@openstatus/icons";
import {
  type CustomTheme,
  THEME_KEYS,
  type Theme,
  type ThemeDefinition,
  generateThemeStyles,
  hasCustomTheme,
  sanitizeCustomTheme,
} from "@openstatus/theme-store";
import { Grid, GridItem } from "@openstatus/ui/components/custom/grid";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { Popover } from "@openstatus/ui/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { Separator } from "@openstatus/ui/components/ui/separator";
import { resolveTimeZone } from "@openstatus/utils";
import { parseAsString, useQueryState } from "nuqs";
import type React from "react";
import { createContext, useContext, useEffect, useMemo, useState } from "react";

import { ExternalLink } from "@/components/common/external-link";
import { SelectTriggerFull } from "@/components/common/select-trigger-full";
import { ThemeSelect } from "@/components/common/theme-select";
import {
  FloatingPopover,
  FloatingPopoverBody,
  FloatingPopoverContent,
  FloatingPopoverDescription,
  FloatingPopoverField,
  FloatingPopoverFooter,
  FloatingPopoverHeader,
  FloatingPopoverTitle,
  FloatingPopoverTrigger,
} from "@/components/content/theme/floating-popover";
import { ThemeCommunityCombobox } from "@/components/themes/theme-community-combobox";
import { clearThemeDraft } from "@/lib/theme-draft";

export const IS_DEV = process.env.NODE_ENV === "development";

export const VARIANT = ["success", "degraded", "error", "info"] as const;
export type VariantType = (typeof VARIANT)[number];

// the card types offered for monitor checks; "manual" belongs to reports only
const CHECK_CARD_TYPE = ["duration", "requests", "runs"] as const;
export const CARD_TYPE = [...CHECK_CARD_TYPE, "manual"] as const;
export type CardType = (typeof CARD_TYPE)[number];

export const BAR_TYPE = ["absolute", "manual"] as const;
export type BarType = (typeof BAR_TYPE)[number];

export const COMMUNITY_THEME = THEME_KEYS;
export type CommunityTheme = (typeof COMMUNITY_THEME)[number];

export const NUMBER_OF_DAYS = [30, 45] as const;
export type NumberOfDays = (typeof NUMBER_OF_DAYS)[number];

// mirrors `configurationLabels` in the dashboard's form-configuration.tsx
const LABELS = {
  type: { absolute: "Monitor checks", manual: "Reports only" },
  value: {
    duration: "Time per status",
    requests: "Number of requests",
    runs: "Number of runs",
    manual: "Worst status of the day",
  },
} as const;

interface StatusPageContextType {
  cardType: CardType;
  setCardType: (cardType: CardType) => void;
  barType: BarType;
  setBarType: (barType: BarType) => void;
  showUptime: boolean;
  setShowUptime: (showUptime: boolean) => void;
  numberOfDays: NumberOfDays;
  setNumberOfDays: (numberOfDays: NumberOfDays) => void;
  communityTheme: CommunityTheme;
  setCommunityTheme: (communityTheme: CommunityTheme) => void;
  /** Unregistered theme previewed from the explorer's builder. */
  draftTheme: Theme | null;
  setDraftTheme: (draftTheme: Theme | null) => void;
  /** IANA zone the page's days and timestamps are rendered in. */
  timezone: string;
}

const StatusPageContext = createContext<StatusPageContextType | null>(null);

export function useStatusPage() {
  const context = useContext(StatusPageContext);
  if (!context) {
    throw new Error("useStatusPage must be used within a StatusPageProvider");
  }
  return context;
}

export function StatusPageProvider({
  children,
  defaultCardType = "duration",
  defaultBarType = "absolute",
  defaultShowUptime = true,
  defaultNumberOfDays = 45,
  defaultCommunityTheme = "default",
  customTheme,
  timezone: pageTimezone = "UTC",
}: {
  children: React.ReactNode;
  defaultCardType?: CardType;
  defaultBarType?: BarType;
  defaultShowUptime?: boolean;
  defaultNumberOfDays?: NumberOfDays;
  defaultCommunityTheme?: CommunityTheme;
  customTheme?: CustomTheme | null;
  timezone?: string;
}) {
  const [cardType, setCardType] = useState<CardType>(defaultCardType);
  const [barType, setBarType] = useState<BarType>(defaultBarType);
  const [showUptime, setShowUptime] = useState<boolean>(defaultShowUptime);
  const [numberOfDays, setNumberOfDays] =
    useState<NumberOfDays>(defaultNumberOfDays);
  const [communityTheme, setCommunityThemeState] = useState<CommunityTheme>(
    defaultCommunityTheme,
  );
  const [draftTheme, setDraftTheme] = useState<Theme | null>(null);
  // the server vetted the zone against Node; an older browser may still not
  // know it and would throw on every formatter
  const timezone = useMemo(() => resolveTimeZone(pageTimezone), [pageTimezone]);

  // a draft shadows the community theme, so picking one discards the draft
  function setCommunityTheme(theme: CommunityTheme) {
    clearThemeDraft();
    setDraftTheme(null);
    setCommunityThemeState(theme);
  }
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (!isMounted) return;
    if (draftTheme) {
      // an unregistered id falls back to the default theme as base, which is
      // what the draft would render over once registered
      recomputeStyles(draftTheme.id, draftTheme);
      return;
    }
    // keep the page's custom vars applied — without them this rewrite
    // clobbers the server-rendered overrides on hydration
    recomputeStyles(
      communityTheme,
      hasCustomTheme(customTheme)
        ? sanitizeCustomTheme(customTheme)
        : undefined,
    );
  }, [communityTheme, isMounted, customTheme, draftTheme]);

  return (
    <StatusPageContext.Provider
      value={{
        cardType,
        setCardType,
        barType,
        setBarType,
        showUptime,
        setShowUptime,
        numberOfDays,
        setNumberOfDays,
        communityTheme,
        setCommunityTheme,
        draftTheme,
        setDraftTheme,
        timezone,
      }}
    >
      {children}
    </StatusPageContext.Provider>
  );
}

export function FloatingButton({
  pageId,
  token,
}: {
  pageId?: number;
  token?: string;
}) {
  const {
    cardType,
    setCardType,
    barType,
    setBarType,
    showUptime,
    setShowUptime,
    numberOfDays,
    setNumberOfDays,
    communityTheme,
    setCommunityTheme,
  } = useStatusPage();
  const [display, setDisplay] = useState(false);
  const [configToken, setConfigToken] = useQueryState(
    "configuration-token",
    parseAsString,
  );

  useEffect(() => {
    const enabled =
      localStorage.getItem("configuration-token") === token ||
      configToken === token;
    const host = window.location.host;
    if (
      (host.includes("localhost") ||
        host.includes("stpg.dev") ||
        host.includes("openstatus.dev") ||
        host.includes("vercel.app")) &&
      enabled
    ) {
      setDisplay(true);
      localStorage.setItem("configuration-token", token);
    } else if (IS_DEV) {
      setDisplay(true);
    }

    if (configToken) setConfigToken(null);
  }, [token, configToken, setConfigToken]);

  if (!display) return null;

  return (
    <FloatingPopover>
      <Popover>
        <FloatingPopoverTrigger
          variant="secondary"
          label="Open status page settings"
        >
          <Icon icon={Settings} size="5" />
        </FloatingPopoverTrigger>
        <FloatingPopoverContent>
          <FloatingPopoverBody>
            <FloatingPopoverHeader>
              <FloatingPopoverTitle>Status Page Settings</FloatingPopoverTitle>
              <FloatingPopoverDescription>
                Configure the status page appearance
              </FloatingPopoverDescription>
            </FloatingPopoverHeader>
            <Grid cols="2" gap="4">
              <FloatingPopoverField label="Status source" htmlFor="bar-type">
                <Select
                  value={barType}
                  onValueChange={(v) => {
                    setBarType(v as BarType);
                    if (v !== "absolute") {
                      setCardType(v as CardType);
                    } else {
                      setCardType("requests");
                    }
                  }}
                >
                  <SelectTriggerFull id="bar-type">
                    <SelectValue />
                  </SelectTriggerFull>
                  <SelectContent>
                    {BAR_TYPE.map((v) => (
                      <SelectItem key={v} value={v}>
                        {LABELS.type[v]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FloatingPopoverField>
              <FloatingPopoverField label="Card shows" htmlFor="card-type">
                <Select
                  value={cardType}
                  onValueChange={(v) => setCardType(v as CardType)}
                  disabled={barType !== "absolute"}
                >
                  <SelectTriggerFull id="card-type">
                    {barType === "manual" ? (
                      <Text tone="muted" truncate>
                        Not available for reports only
                      </Text>
                    ) : (
                      <SelectValue />
                    )}
                  </SelectTriggerFull>
                  <SelectContent>
                    {CHECK_CARD_TYPE.map((v) => (
                      <SelectItem key={v} value={v}>
                        {LABELS.value[v]}
                      </SelectItem>
                    ))}
                    {/* a stored value that is not offered here still needs an item to render */}
                    {cardType === "manual" ? (
                      <SelectItem value={cardType} disabled>
                        {LABELS.value[cardType]}
                      </SelectItem>
                    ) : null}
                  </SelectContent>
                </Select>
              </FloatingPopoverField>
              {cardType === "runs" && barType === "absolute" ? (
                <GridItem span="2">
                  <Text as="p" tone="muted" size="xs">
                    Each scheduled check counts once and fails only when at
                    least half of the cloud regions that reported fail.
                    Heartbeat and private-location-only monitors keep counting
                    requests.
                  </Text>
                </GridItem>
              ) : null}
              <FloatingPopoverField label="Show Uptime" htmlFor="show-uptime">
                <Select
                  value={showUptime ? "true" : "false"}
                  onValueChange={(v) => setShowUptime(v === "true")}
                >
                  <SelectTriggerFull id="show-uptime">
                    <SelectValue />
                  </SelectTriggerFull>
                  <SelectContent>
                    {["true", "false"].map((v) => (
                      <SelectItem key={v} value={v}>
                        <Text transform="capitalize">{v}</Text>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FloatingPopoverField>
              <FloatingPopoverField label="History" htmlFor="number-of-days">
                <Select
                  value={String(numberOfDays)}
                  onValueChange={(v) =>
                    setNumberOfDays(Number(v) as NumberOfDays)
                  }
                >
                  <SelectTriggerFull id="number-of-days">
                    <SelectValue />
                  </SelectTriggerFull>
                  <SelectContent>
                    {NUMBER_OF_DAYS.map((v) => (
                      <SelectItem key={v} value={String(v)}>
                        {v} days
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FloatingPopoverField>
              <FloatingPopoverField label="Theme" htmlFor="theme">
                <ThemeSelect id="theme" />
              </FloatingPopoverField>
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
            </Grid>
          </FloatingPopoverBody>
          <Separator />
          <FloatingPopoverFooter>
            <Button size="sm" asChild>
              <ExternalLink
                href={
                  pageId
                    ? `https://app.openstatus.dev/status-pages/${pageId}/components?type=${barType}&value=${cardType}&uptime=${showUptime}&theme=${communityTheme}&days=${numberOfDays}`
                    : "https://app.openstatus.dev/status-pages"
                }
              >
                Save Configuration
              </ExternalLink>
            </Button>
          </FloatingPopoverFooter>
        </FloatingPopoverContent>
      </Popover>
    </FloatingPopover>
  );
}

/** Unregistered ids (builder drafts) fall back to the default theme as base. */
export function recomputeStyles(
  newTheme: string,
  overrides?: Partial<ThemeDefinition>,
) {
  try {
    // Only update the text content of existing style tags, don't remove them
    // This prevents React hydration errors during navigation
    const allThemeStyles = document.querySelectorAll(
      "style[id='theme-styles']",
    );
    const newStyles = generateThemeStyles(newTheme, overrides);

    // Update all style elements with the same content
    // This way React can manage the DOM without conflicts
    allThemeStyles.forEach((style) => {
      style.textContent = newStyles;
    });
  } catch (error) {
    console.error(error);
  }
}
