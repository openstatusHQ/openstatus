"use client";

import { DirectionProvider } from "@openstatus/ui/components/ui/direction";
import { useEffect } from "react";

type Direction = "ltr" | "rtl";

// The root layout sits above the locale segment and renders this.
const ROOT_LANG = "en";

/**
 * Applies the locale's language and direction to its subtree and to `<html>`,
 * since popovers, dropdowns and toasts portal to `<body>`.
 */
export function LocaleShell({
  lang,
  dir,
  children,
}: {
  lang: string;
  dir: Direction;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = dir;
    return () => {
      root.lang = ROOT_LANG;
      root.removeAttribute("dir");
    };
  }, [lang, dir]);

  return (
    <DirectionProvider dir={dir}>
      <div lang={lang} dir={dir}>
        {children}
      </div>
    </DirectionProvider>
  );
}
