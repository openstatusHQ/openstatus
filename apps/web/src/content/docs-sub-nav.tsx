"use client";

import { Text } from "@openstatus/ui/components/custom/text";
import { usePathname } from "next/navigation";
import { Fragment } from "react";

import { CopyDropdownButton } from "../components/common/copy-button";
import {
  SubNavBar,
  SubNavLink,
  SubNavTrail,
} from "../components/content/site/sub-nav";

export function DocsSubNav() {
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean).slice(0, -1);

  return (
    <SubNavBar mono>
      <SubNavTrail>
        {segments.map((segment, index) => (
          <Fragment key={segment}>
            <SubNavLink href={`/${segments.slice(0, index + 1).join("/")}`}>
              {segment.split("-").join(" ")}
            </SubNavLink>
            {index < segments.length - 1 ? (
              <Text tone="muted">{" | "}</Text>
            ) : null}
          </Fragment>
        ))}
      </SubNavTrail>
      <CopyDropdownButton flush />
    </SubNavBar>
  );
}
