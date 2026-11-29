"use client";

import { Sidebar as SidebarIcon } from "@openstatus/icons";
import { THEMES, THEME_KEYS } from "@openstatus/theme-store";
import { StatusBanner } from "@openstatus/ui/components/blocks/status-banner";
import {
  Status,
  StatusContent,
  StatusDescription,
  StatusHeader,
  StatusTitle,
} from "@openstatus/ui/components/blocks/status-layout";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { Input } from "@openstatus/ui/components/ui/input";
import { Separator } from "@openstatus/ui/components/ui/separator";
import { useSidebar } from "@openstatus/ui/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { useQuery } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { useQueryStates } from "nuqs";
import { useEffect, useState } from "react";

import { Link } from "../../components/common/link";
import { ThemeSelect } from "../../components/common/theme-select";
import {
  Prose,
  ProseCode,
  ProseList,
} from "../../components/content/layout/prose";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionGroupHeader,
  SectionHeader,
  SectionTitle,
} from "../../components/content/layout/section";
import {
  ThemeCard,
  ThemeCardCanvas,
  ThemeCardMeta,
  ThemeCardPreview,
  ThemeCardSkeleton,
  ThemeExplorerSubtitle,
  ThemeExplorerTitle,
  ThemePlayground,
  ThemePreview,
  ThemePreviewBody,
  ThemePreviewLabel,
  ThemeSwatch,
  ThemeSwatchSkeleton,
} from "../../components/content/theme/explorer";
import { recomputeStyles } from "../../components/status-page/floating-button";
import { StatusComponentStatic } from "../../components/status-page/static/status-component-static";
import { ThemePromptButton } from "../../components/themes/theme-agent-actions";
import { useThemeBuilder } from "../../components/themes/theme-builder-provider";
import { ThemePalettePicker } from "../../components/themes/theme-palette-picker";
import { ThemePasteDialog } from "../../components/themes/theme-paste-dialog";
import { monitors } from "../../data/monitors";
import { defaultLocale } from "../../i18n/config";
import { clearThemeDraft, saveThemeDraft } from "../../lib/theme-draft";
import {
  THEME_SKILL_INSTALL_COMMAND,
  THEME_SKILL_URL,
} from "../../lib/theme-prompt";
import { useTRPC } from "../../lib/trpc/client";
import { searchParamsParsers } from "./search-params";

const MAIN_COLORS = [
  { key: "--primary", label: "Primary" },
  { key: "--success", label: "Operational" },
  { key: "--destructive", label: "Error" },
  { key: "--warning", label: "Degraded" },
  { key: "--info", label: "Maintenance" },
] as const;

// TODO: add keyboard navigation for selection?

export function Client() {
  const { resolvedTheme } = useTheme();
  const [isMounted, setIsMounted] = useState(false);
  const [{ q, t }, setSearchParams] = useQueryStates(searchParamsParsers);
  const theme = t ? THEMES[t as keyof typeof THEMES] : undefined;
  const { toggleSidebar } = useSidebar();
  const builder = useThemeBuilder();

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (isMounted && t) {
      recomputeStyles(t);
    }
  }, [t, isMounted]);

  return (
    <SectionGroup>
      <SectionGroupHeader>
        <ThemeExplorerTitle>Status Page Theme Explorer</ThemeExplorerTitle>
        <ThemeExplorerSubtitle>
          View all the openstatus themes for your status page and learn how to
          create your own theme.
        </ThemeExplorerSubtitle>
      </SectionGroupHeader>
      <Section>
        <SectionHeader>
          <SectionTitle>Explorer</SectionTitle>
          <SectionDescription>
            Search for your favorite status page theme.{" "}
            <Link href="#contribute-theme">Contribute your own?</Link>
          </SectionDescription>
        </SectionHeader>
        <ThemePreview>
          <ThemePreviewLabel>{theme?.name}</ThemePreviewLabel>
          <ThemePreviewBody>
            <ThemePlaygroundStatus size="preview" />
          </ThemePreviewBody>
        </ThemePreview>
        <Stack direction="row" gap="3">
          <ThemeSelect width="compact" />
          <Input
            placeholder={`Search from ${THEME_KEYS.length} themes`}
            value={q ?? ""}
            onChange={(e) => {
              if (e.target.value.length === 0) {
                setSearchParams({ q: null });
              }
              setSearchParams({ q: e.target.value.trim().toLowerCase() });
            }}
          />
          <ThemePalettePicker />
        </Stack>
        <Grid as="ul" cols={{ base: "1", sm: "2", lg: "3" }} gap="3">
          {THEME_KEYS.filter((k) => {
            const theme = THEMES[k];
            return (
              theme.author.name
                .toLowerCase()
                .includes(q?.toLowerCase() ?? "") ||
              theme.name.toLowerCase().includes(q?.toLowerCase() ?? "")
            );
          }).map((k) => {
            const theme = THEMES[k];
            const style = isMounted
              ? theme[resolvedTheme as "dark" | "light"]
              : undefined;

            return (
              <ThemeCard key={k}>
                <ThemeCardPreview
                  active={k === t}
                  data-theme={k}
                  onSelect={() => setSearchParams({ t: k })}
                >
                  {isMounted ? (
                    <ThemeCardCanvas vars={style}>
                      <ThemePlaygroundStatus size="card" />
                    </ThemeCardCanvas>
                  ) : (
                    <ThemeCardSkeleton />
                  )}
                </ThemeCardPreview>
                <Stack direction="row" align="start" justify="between" gap="2">
                  <ThemeCardMeta>
                    <Text
                      as="div"
                      size="sm"
                      weight="medium"
                      tone="foreground"
                      truncate
                      tight
                    >
                      {theme.name}
                    </Text>
                    <Text as="div" font="mono" size="xs">
                      <Link
                        href={theme.author.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        tone="muted"
                      >
                        by {theme.author.name}
                      </Link>
                    </Text>
                  </ThemeCardMeta>
                  <Stack direction="row" gap="0.5">
                    {MAIN_COLORS.map((color) => {
                      const backgroundColor = style
                        ? style[color.key]
                        : undefined;

                      if (!isMounted) {
                        return <ThemeSwatchSkeleton key={color.key} />;
                      }
                      return (
                        <TooltipProvider key={color.key}>
                          <Tooltip>
                            <TooltipTrigger>
                              <ThemeSwatch color={backgroundColor} />
                            </TooltipTrigger>
                            <TooltipContent>{color.label}</TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      );
                    })}
                  </Stack>
                </Stack>
              </ThemeCard>
            );
          })}
        </Grid>
      </Section>
      <Separator />
      <Section>
        <SectionHeader id="contribute-theme">
          <SectionTitle>Contribute Theme</SectionTitle>
          <SectionDescription>
            Contribute your own theme to the community.
          </SectionDescription>
        </SectionHeader>
        <Prose>
          <Text as="p">
            A theme is a set of CSS variable overrides for light and dark mode
            in the <ProseCode>@openstatus/theme-store</ProseCode> package. If
            you are familiar with shadcn, you know the trick (it also lets you
            override <ProseCode>--radius</ProseCode>). Three ways to get one:
          </Text>
          <ProseList>
            <Text as="li">
              <Text as="strong">Build it</Text> in the theme builder and copy it
              as a TypeScript file, JSON or CSS.
            </Text>
            <Text as="li">
              <Text as="strong">Let your agent design it.</Text> Copy the prompt
              from the builder, or install the{" "}
              <Link href={THEME_SKILL_URL}>openstatus-theme skill</Link> with{" "}
              <ProseCode>{THEME_SKILL_INSTALL_COMMAND}</ProseCode>. Paste the
              reply into the builder to preview it.
            </Text>
            <Text as="li">
              <Text as="strong">Write it by hand</Text> following the existing
              themes in the{" "}
              <Link href="https://github.com/openstatusHQ/openstatus/tree/main/packages/theme-store">
                GitHub directory
              </Link>
              .
            </Text>
          </ProseList>
          <Stack direction="row" wrap gap="2">
            <ThemePromptButton variant="default" />
            <ThemePasteDialog variant="outline" />
            <Button variant="outline" onClick={toggleSidebar}>
              <SidebarIcon />
              Toggle Sidebar
            </Button>
          </Stack>
          <Text as="p">
            Preview the theme from the builder on a full status page (the{" "}
            <ProseCode>status</ProseCode> slug). Unchanged themes open the
            community theme switcher instead:
          </Text>
          <Button
            onClick={() => {
              // NOTE: we use it to display the 'floating-theme' component
              sessionStorage.setItem("community-theme", "true");
              if (builder.isModified) saveThemeDraft(builder.theme);
              else clearThemeDraft();
              window.location.href = `/status/${defaultLocale}`;
            }}
          >
            Test it
          </Button>
          <Text as="p">
            Once you are happy, copy the TypeScript file into{" "}
            <ProseCode>packages/theme-store/src</ProseCode>, register it in{" "}
            <ProseCode>index.ts</ProseCode> and open a pull request. Or paste
            the CSS variables into your own status page&apos;s custom theme in
            the dashboard, no pull request needed.
          </Text>
        </Prose>
      </Section>
      <Separator />
      <Section>
        <Prose>
          <Text as="p">
            Why don't we allow custom css styles to be overridden and only
            support themes?
          </Text>
          <ProseList>
            <Text as="li">Keep it simple for the user</Text>
            <Text as="li">Don't end up with a xmas tree</Text>
            <Text as="li">Keep the theme consistent</Text>
            <Text as="li">Avoid conflicts with other styles</Text>
            <Text as="li">
              Keep the theme maintainable (but this will also mean, a change
              will affect all users)
            </Text>
          </ProseList>
        </Prose>
      </Section>
    </SectionGroup>
  );
}

function ThemePlaygroundStatus({
  size,
}: Pick<React.ComponentProps<typeof ThemePlayground>, "size">) {
  const trpc = useTRPC();
  const { data: uptimeData, isLoading } = useQuery(
    trpc.statusPage.getNoopUptime.queryOptions(),
  );
  return (
    <ThemePlayground size={size}>
      <Status variant="success">
        <StatusHeader>
          <StatusTitle>Acme Inc.</StatusTitle>
          <StatusDescription>
            Get informed about our services.
          </StatusDescription>
        </StatusHeader>
        <StatusBanner status="success" />
        <StatusContent>
          {/* TODO: create mock data */}
          <StatusComponentStatic
            status="success"
            data={uptimeData?.data || []}
            monitor={monitors[0]}
            showUptime={true}
            uptime={uptimeData?.uptime}
            isLoading={isLoading}
          />
        </StatusContent>
      </Status>
    </ThemePlayground>
  );
}
