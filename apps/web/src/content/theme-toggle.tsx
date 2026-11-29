"use client";

import { System, Dark, Light } from "@openstatus/icons";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

import {
  ThemeToggleButton,
  ThemeToggleGroup,
  ThemeTogglePlaceholder,
} from "../components/content/site/theme-toggle";

export function ThemeToggle() {
  const { setTheme, theme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <ThemeToggleGroup placeholder>
        <ThemeTogglePlaceholder icon={Light} />
        <ThemeTogglePlaceholder icon={Dark} />
        <ThemeTogglePlaceholder icon={System} />
      </ThemeToggleGroup>
    );
  }

  return (
    <ThemeToggleGroup>
      <ThemeToggleButton
        active={theme === "light"}
        onClick={() => setTheme("light")}
      >
        [light]
      </ThemeToggleButton>
      <ThemeToggleButton
        active={theme === "dark"}
        onClick={() => setTheme("dark")}
      >
        [dark]
      </ThemeToggleButton>
      <ThemeToggleButton
        active={theme === "system"}
        onClick={() => setTheme("system")}
      >
        [system]
      </ThemeToggleButton>
    </ThemeToggleGroup>
  );
}
