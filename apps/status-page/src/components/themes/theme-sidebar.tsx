"use client";

import { Copy, Reset } from "@openstatus/icons";
import {
  type Theme,
  type ThemeExportFormat,
  type ThemeVarName,
  serializeTheme,
} from "@openstatus/theme-store";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@openstatus/ui/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarMenu,
  useSidebar,
} from "@openstatus/ui/components/ui/sidebar";
import { TabsTrigger } from "@openstatus/ui/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { useDebounce } from "@openstatus/ui/hooks/use-debounce";
import { useDebounceCallback } from "@openstatus/ui/hooks/use-debounce-callback";
import { useTheme } from "next-themes";
import { useQueryStates } from "nuqs";
import { useEffect, useState } from "react";

import { IconButton } from "@/components/common/button/icon-button";
import { MenuChevron } from "@/components/common/menu-chevron";
import {
  SidebarPanelCheckbox,
  SidebarPanelColorInput,
  SidebarPanelContent,
  SidebarPanelFooter,
  SidebarPanelHeader,
  SidebarPanelInput,
  SidebarPanelRow,
  SidebarPanelSection,
  SidebarPanelTabs,
  SidebarPanelTabsList,
  SidebarPanelTabsSkeleton,
  SidebarPanelValueSkeleton,
} from "@/components/content/theme/sidebar-panel";
import { recomputeStyles } from "@/components/status-page/floating-button";

import { searchParamsParsers } from "../../app/(public)/search-params";
import { ThemePromptButton } from "./theme-agent-actions";
import { useThemeBuilder } from "./theme-builder-provider";
import { ThemePasteDialog } from "./theme-paste-dialog";

type ThemeBuilderColor = {
  label: string;
  type: "color";
  values: { id: ThemeVarName; label: string }[];
};

type ThemeBuilderCheckbox = {
  label: string;
  type: "checkbox";
  values: { id: ThemeVarName; label: string }[];
  options: { value: string; label: boolean }[];
};

type ThemeInfoField = "id" | "name" | "author.name" | "author.url";

const THEME_BUILDER_INFO: { id: ThemeInfoField; label: string }[] = [
  { id: "id", label: "ID" },
  { id: "name", label: "Name" },
  { id: "author.name", label: "Author" },
  { id: "author.url", label: "Link" },
];

const THEME_EXPORT_FORMATS: { id: ThemeExportFormat; label: string }[] = [
  { id: "ts", label: "TypeScript file" },
  { id: "json", label: "JSON" },
  { id: "css", label: "CSS variables" },
];

const THEME_STYLE_BUILDER = {
  base: {
    label: "Base Colors",
    type: "color",
    values: [
      { id: "--foreground", label: "Foreground" },
      { id: "--background", label: "Background" },
      // consider linking both border and input to the same color
      { id: "--border", label: "Border" },
      { id: "--input", label: "Input" },
    ],
  },
  status: {
    label: "Status Colors",
    type: "color",
    values: [
      { id: "--success", label: "Operational" },
      { id: "--destructive", label: "Error" },
      { id: "--warning", label: "Degraded" },
      { id: "--info", label: "Maintenance" },
    ],
  },
  brand: {
    label: "Brand Colors",
    type: "color",
    values: [
      { id: "--primary", label: "Primary" },
      { id: "--primary-foreground", label: "Primary Foreground" },
      // consider linking both secondary, muted, accent to the same color
      { id: "--secondary", label: "Secondary" },
      { id: "--muted", label: "Muted" },
      { id: "--muted-foreground", label: "Muted Foreground" },
      { id: "--accent", label: "Accent" },
      { id: "--accent-foreground", label: "Accent Foreground" },
    ],
  },
  "border-radius": {
    label: "Border Radius",
    type: "checkbox",
    values: [{ id: "--radius", label: "Border Radius" }],
    options: [
      { value: "0rem", label: false },
      { value: "0.625rem", label: true },
    ],
  },
} satisfies Record<string, ThemeBuilderColor | ThemeBuilderCheckbox>;

function getInfo(theme: Theme, field: ThemeInfoField) {
  switch (field) {
    case "id":
      return theme.id;
    case "name":
      return theme.name;
    case "author.name":
      return theme.author.name;
    case "author.url":
      return theme.author.url;
  }
}

function setInfo(theme: Theme, field: ThemeInfoField, value: string): Theme {
  switch (field) {
    case "id":
      return { ...theme, id: value };
    case "name":
      return { ...theme, name: value };
    case "author.name":
      return { ...theme, author: { ...theme.author, name: value } };
    case "author.url":
      return { ...theme, author: { ...theme.author, url: value } };
  }
}

export function ThemeSidebar(props: React.ComponentProps<typeof Sidebar>) {
  const [{ b }, setSearchParams] = useQueryStates(searchParamsParsers);
  const { theme: newTheme, setTheme: setNewTheme, reset } = useThemeBuilder();
  const { resolvedTheme, setTheme } = useTheme();
  const { copy } = useCopyToClipboard();
  const [isMounted, setIsMounted] = useState(false);
  const debouncedNewTheme = useDebounce(newTheme, 100);
  const { setOpen } = useSidebar();

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (b) {
      setOpen(true);
      setSearchParams({ b: null });
    }
  }, [b, setOpen, setSearchParams]);

  useEffect(() => {
    if (!resolvedTheme || !isMounted) return;
    recomputeStyles(debouncedNewTheme.id, { ...debouncedNewTheme });
  }, [resolvedTheme, isMounted, debouncedNewTheme]);

  function copyTheme(format: ThemeExportFormat) {
    const label = THEME_EXPORT_FORMATS.find((f) => f.id === format)?.label;
    copy(serializeTheme(newTheme, format), { withToast: `Copied ${label}` });
  }

  return (
    <Sidebar side="right" {...props}>
      <SidebarPanelHeader>
        <Stack direction="row" align="center" justify="between" gap="2">
          <Text as="div">Theme Builder</Text>
          <Tooltip>
            <TooltipTrigger asChild>
              <IconButton label="Reset" onClick={reset}>
                <Reset />
              </IconButton>
            </TooltipTrigger>
            <TooltipContent side="left">
              <Text as="p">Reset theme</Text>
            </TooltipContent>
          </Tooltip>
        </Stack>
      </SidebarPanelHeader>
      <SidebarPanelContent>
        <SidebarPanelSection label="Agent" collapsible padding="top" inset>
          <Text as="p" tone="muted" size="xs">
            Let your agent design the theme. The prompt carries the current
            configuration and the output format you can paste back here.
          </Text>
          <ThemePromptButton size="sm" />
        </SidebarPanelSection>
        <SidebarPanelSection label="Information" collapsible>
          <SidebarMenu>
            {THEME_BUILDER_INFO.map((config) => (
              <SidebarPanelRow key={config.id}>
                <SidebarPanelInput
                  id={config.id}
                  label={config.label}
                  value={getInfo(newTheme, config.id)}
                  onChange={(e) =>
                    setNewTheme((prev) =>
                      setInfo(prev, config.id, e.target.value),
                    )
                  }
                />
              </SidebarPanelRow>
            ))}
          </SidebarMenu>
        </SidebarPanelSection>
        <SidebarPanelSection label="Theme Mode">
          <SidebarMenu>
            <SidebarPanelRow>
              {!isMounted ? (
                <SidebarPanelTabsSkeleton />
              ) : (
                <SidebarPanelTabs
                  value={resolvedTheme}
                  onValueChange={(value) => setTheme(value as "light" | "dark")}
                >
                  <SidebarPanelTabsList>
                    <TabsTrigger value="light">Light</TabsTrigger>
                    <TabsTrigger value="dark">Dark</TabsTrigger>
                  </SidebarPanelTabsList>
                </SidebarPanelTabs>
              )}
            </SidebarPanelRow>
          </SidebarMenu>
        </SidebarPanelSection>
        {Object.entries(THEME_STYLE_BUILDER).map(([key, config]) => (
          <SidebarPanelSection key={key} label={config.label} collapsible>
            <SidebarMenu>
              {config.values.map((value) => (
                <SidebarPanelRow key={value.id}>
                  <Text truncate>{value.label}</Text>
                  <ThemeValueSelector
                    config={config}
                    id={value.id}
                    theme={newTheme}
                    setTheme={setNewTheme}
                    isMounted={isMounted}
                  />
                </SidebarPanelRow>
              ))}
            </SidebarMenu>
          </SidebarPanelSection>
        ))}
      </SidebarPanelContent>
      <SidebarPanelFooter>
        <Grid cols="2" gap="2">
          <ThemePasteDialog variant="outline" size="sm" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm">
                <Copy />
                Copy
                <MenuChevron />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {THEME_EXPORT_FORMATS.map((format) => (
                <DropdownMenuItem
                  key={format.id}
                  onSelect={() => copyTheme(format.id)}
                >
                  {format.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </Grid>
      </SidebarPanelFooter>
    </Sidebar>
  );
}

function ThemeValueSelector(props: {
  config: ThemeBuilderColor | ThemeBuilderCheckbox;
  id: ThemeVarName;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  isMounted: boolean;
}) {
  const { resolvedTheme } = useTheme();

  const handleChange = useDebounceCallback((value: string) => {
    const mode = resolvedTheme as "light" | "dark";
    props.setTheme({
      ...props.theme,
      [mode]: {
        ...props.theme[mode],
        [props.id]: value,
      },
    });
  }, 100);

  if (!props.isMounted || !resolvedTheme) return <SidebarPanelValueSkeleton />;

  const mode = resolvedTheme as "light" | "dark";
  const value = props.theme[mode][props.id];

  if (props.config.type === "color") {
    return (
      <SidebarPanelColorInput
        id={props.id}
        value={value}
        onValueChange={handleChange}
      />
    );
  }

  if (props.config.type === "checkbox") {
    const { options } = props.config;
    const checked =
      options.find((option) => option.value === value)?.label ?? false;
    return (
      <SidebarPanelCheckbox
        id={props.id}
        checked={checked}
        onCheckedChange={(checked) =>
          props.setTheme({
            ...props.theme,
            [mode]: {
              ...props.theme[mode],
              [props.id]: checked
                ? (options.find((option) => option.label === true)?.value ?? "")
                : (options.find((option) => option.label === false)?.value ??
                  ""),
            },
          })
        }
      >
        {value ?? options.find((option) => option.label === false)?.value ?? ""}
      </SidebarPanelCheckbox>
    );
  }

  return (
    <Text tone="muted" font="mono" size="xs" push>
      {value}
    </Text>
  );
}
